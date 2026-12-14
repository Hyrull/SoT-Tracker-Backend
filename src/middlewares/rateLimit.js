// Tiny in-memory fixed-window limiter. Single instance only (counters reset on restart), which is all this app needs.

// Behind Cloudflare Tunnel every request reaches us from cloudflared, so req.ip is the same for everyone.
// Cloudflare puts the real visitor in CF-Connecting-IP. Only trustworthy because the origin isn't supposed to be reachable except through the tunnel.
const getClientIp = (req) => String(req.headers['cf-connecting-ip'] || req.ip).slice(0, 64)

const rateLimit = ({ windowMs, max, message, key }) => {
  const hits = new Map() // key -> { count, resetAt }

  // sweep expired windows so the map can't grow forever
  setInterval(() => {
    const now = Date.now()
    for (const [id, entry] of hits) {
      if (entry.resetAt <= now) hits.delete(id)
    }
  }, windowMs).unref()

  return (req, res, next) => {
    const id = key(req)
    const now = Date.now()

    let entry = hits.get(id)
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs }
      hits.set(id, entry)
    }

    entry.count++
    if (entry.count > max) {
      res.set('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)))
      // frontend reads `message` on login/signup and `error` on update, so both are sent
      return res.status(429).json({ error: message, message })
    }

    next()
  }
}

// per IP: stops password guessing and mass account creation (both cost a bcrypt hash)
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 min
  max: 20,
  message: 'Too many login attempts. Please try again in a few minutes.',
  key: getClientIp
})

export const signupLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5,
  message: 'Too many accounts created from this connection. Please try again later.',
  key: getClientIp
})

// per user (must run after auth): every attempt costs 2 upstream calls to seaofthieves.com, even the failing ones
export const updateLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 min
  max: 5,
  message: 'You are refreshing too often. Please wait a minute.',
  key: (req) => req.auth.userId
})
