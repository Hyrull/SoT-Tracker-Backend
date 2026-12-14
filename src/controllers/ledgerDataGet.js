import { logger } from '../lib/logger.js'
import UserData from '../models/userData.js'

export const ledgerDataGet = async (req, res) => {
  const userId = req.auth.userId
  try {
    const user = await UserData.findOne({ userId }).select('sotLedgers').lean()
    if (!user) {
      return res.status(404).json({ message: 'User not found' })
    }

    // ledgers are disabled in dataUpdate right now so nothing writes this field. 204 instead of an empty 200
    if (!user.sotLedgers || Object.keys(user.sotLedgers).length === 0) {
      return res.status(204).end()
    }

    return res.status(200).json(user.sotLedgers)
  
  } catch (error) {
    logger.error("Error fetching ledger data: ", error)
    res.status(500).json({ message: 'Error fetching your ledger data' })
  }
}