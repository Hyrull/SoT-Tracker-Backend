import { createServer } from 'http'
import { disconnect } from 'mongoose'
import app from './src/app.js'
import { logger } from './src/lib/logger.js'

const PORT = process.env.PORT || 10000
const server = createServer(app)

server.listen(PORT, '0.0.0.0', () => {
  logger.success('Server is up!')
})

// GRACEFUL SHUTDOWN (docker stop sends SIGTERM): finish in-flight requests and saves, then close the DB
const shutdown = (signal) => {
  logger.info(`${signal} received, shutting down...`)

  setTimeout(() => {
    logger.error('Shutdown took too long, forcing exit.')
    process.exit(1)
  }, 10 * 1000).unref() // 10s

  server.close(async () => {
    await disconnect()
    process.exit(0)
  })
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))

// message only for rejections, the reason could be an axios error that carries the rat cookie
process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled rejection:', reason?.message || reason)
})

process.on('uncaughtException', (err) => {
  logger.error('Uncaught exception:', err)
  process.exit(1) // state is unknown after this, let docker restart us
})