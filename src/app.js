import 'dotenv/config'
import express, { json } from 'express'
import cors from 'cors'
import mongoose, { connect } from 'mongoose'
import { logger } from './lib/logger.js'
import dataRoutes from './routes/dataRoutes.js'
import userRoutes from './routes/userRoutes.js'

// Fail fast to make sure everything we need is here
for (const name of ['MONGODB_LOGIN', 'JWT_SECRET']) {
  if (!process.env[name]) throw new Error(`FATAL: ${name} is missing in .env.`)
}

const app = express()
app.disable('x-powered-by')

connect(process.env.MONGODB_LOGIN)
.then(() => logger.success('Connected to MongoDB!'))
.catch((err) => {
  logger.error('Connection to MongoDB failed! Error: ', err)
  process.exit(1) // no point serving requests that can't work. docker's restart policy brings us back up
})

// cors before json so that body parsing errors (400) still get the CORS headers and the frontend can read them
app.use(cors({
  origin: [
    'http://localhost:5173',
    process.env.FRONTEND_URL || 'https://sot-tracker.com',
    'http://sot-tracker.com'
  ].filter(Boolean)
}))

app.use(json())

// ROUTES
app.use('/api/data', dataRoutes)
app.use('/api/auth', userRoutes)

// HEALTH CHECK PING
app.get('/api/health', (req, res) => {
  // 1 = connected. Without this the health check says OK even with the DB down... oops
  if (mongoose.connection.readyState !== 1) return res.status(503).send('Database unavailable')
  res.status(200).send('OK')
})

// Anything that isn't a route
app.use((req, res) => {
  res.status(404).json({ error: 'Route not found.' })
})

// Safety net for what controllers don't catch themselves (malformed JSON body, oversized body...).
// Without it Express answers with an HTML page containing the stack trace and file paths
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err)

  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body.' })
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request body too large.' })

  logger.error('Unhandled error:', err)
  res.status(500).json({ error: 'Internal server error.' })
})

export default app