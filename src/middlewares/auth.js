import jwt from 'jsonwebtoken'
import User from '../models/user.js'
import { logger } from '../lib/logger.js'
const { verify } = jwt

export default async (req, res, next) => {
  if (!req.headers.authorization) {
    return res.status(401).json({ message: 'Authorization header missing' })
  }

  // Extract the token from the Authorization header ("Bearer <token>")
  const [scheme, token] = req.headers.authorization.split(' ')

  let decoded
  try {
    if (scheme !== 'Bearer' || !token) throw new Error('Not a bearer token')
    decoded = verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] })
  } catch (error) {
    return res.status(401).json({ message: 'Authentication failed' })
  }

  try {
    // Tokens last 28 days, so we check them against the DB on every request:
    // - deleted account -> user is gone -> 401
    // - tokenVersion bumped on the User -> every token issued before that is dead (tokens from before this existed have no field = version 0)
    const user = await User.findById(decoded.userId).select('tokenVersion').lean()
    if (!user || (decoded.tokenVersion ?? 0) !== (user.tokenVersion ?? 0)) {
      return res.status(401).json({ message: 'Authentication failed' })
    }

    req.auth = { 
      userId: decoded.userId,
      nickname: decoded.nickname
    }
    next()
  } catch (error) {
    // DB hiccup, not the user's fault: don't log them out with a 401
    logger.error('Auth check failed: ', error)
    return res.status(500).json({ message: 'Could not verify your session.' })
  }
}