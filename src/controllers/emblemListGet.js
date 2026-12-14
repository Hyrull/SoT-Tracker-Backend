import { logger } from '../lib/logger.js'
import UserData from '../models/userData.js'

export const emblemListGet = async (req, res) => {
  const userId = req.auth.userId
  try {
    // Cheap read first. lastUpdated only changes when /update rewrites sotData, so it works as an ETag
    // and lets us answer 304 without loading the big document at all.
    const meta = await UserData.findOne({ userId }).select('lastUpdated').lean()
    if (!meta) {
      return res.status(404).json({ message: 'User not found' })
    }

    const etag = `W/"${userId}-${meta.lastUpdated ? new Date(meta.lastUpdated).getTime() : 0}"`
    res.set('Cache-Control', 'private, no-cache') // per-user data: the browser may keep it but has to revalidate every time
    if (req.get('If-None-Match') === etag) {
      res.set('ETag', etag)
      return res.status(304).end()
    }

    // lean = plain object, so Object.keys is accurate (on a MongooseMap it returns internal keys)
    const user = await UserData.findOne({ userId }).select('sotData').lean()

    if (!user || !user.sotData || Object.keys(user.sotData).length === 0) {
      return res.status(204).end() // No content. Happens when a fresh account didn't import any data. frontend handles this
    }

    res.set('ETag', etag)
    return res.status(200).json(user.sotData)
  
  } catch (error) {
    logger.error('Error fetching commendations:', error)
    res.status(500).json({ message: 'Error fetching your commendations' })
  }
}


// Same thing as above except it's for internal use and not an HTTP response
export const getUserEmblems = async (userId) => {
  const user = await UserData.findOne({ userId })
  
  if (!user) {
    throw new Error('USER_NOT_FOUND')
  }

  if (!user.sotData || Object.keys(user.sotData).length === 0) {
    throw new Error('NO_DATA')
  }

  return user.sotData
}