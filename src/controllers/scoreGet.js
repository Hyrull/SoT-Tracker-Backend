import { logger } from '../lib/logger.js'
import UserData from '../models/userData.js'

export const scoreGet = async (req, res) => {
  const userId = req.auth.userId
  const username = req.auth.nickname
  
  try {
    // only the score, not the whole (huge) sotData document. lean = no hydration
    const userData = await UserData.findOne({ userId }).select('score').lean()
    
    if (!userData) {
      return res.status(404).json({ success: false, error: 'User not found' })
    }
    
    // Return the pre-calculated score. A fresh account (or one that never synced) simply has no score yet, so it falls back to zeros
    const currentScore = userData.score?.current || 0
    const maximumScore = userData.score?.maximum || 0
    const percentage = maximumScore > 0 
      ? Number(((currentScore / maximumScore) * 100).toFixed(2)) 
      : 0
    
    return res.json({
      username: username,
      success: true,
      currentScore,
      maximumScore,
      percentage
    })
    
  } catch (error) {
    logger.error('Error fetching score:', error)
    return res.status(500).json({
      success: false,
      error: 'Failed to fetch score'
    })
  }
}