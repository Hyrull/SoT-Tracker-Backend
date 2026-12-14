import { logger } from "../lib/logger.js"
import { encrypt } from "../lib/crypto.js"
import User from "../models/user.js"

const RAT_MAX_LENGTH = 4096 // real RAT tokens are way shorter, this only stops someone storing megabytes

export const userRatUpdate = async (req, res) => {

  // body could be anything, encrypt() returns null on non-strings and we'd end up saving that
  if (typeof req.body?.ratToken !== 'string') {
    return res.status(400).json({ message: "'ratToken' must be a string." })
  }

  const ratToken = req.body.ratToken.trim()

  if (!ratToken) {
    return res.status(400).json({ message: "No 'ratToken' entered." })
  }

  if (ratToken.length > RAT_MAX_LENGTH) {
    return res.status(400).json({ message: "'ratToken' is too long." })
  }

  const encryptedRat = encrypt(ratToken)
  if (!encryptedRat) {
    // never save a null over the user's existing token
    return res.status(500).json({ message: 'Error updating rat token' })
  }

  try {
    // Fetch the user from the database
    const user = await User.findById(req.auth.userId)

    if (!user) {
      return res.status(404).json({ message: 'User not found' })
    }

    // Update the user's ratToken
    user.ratToken = encryptedRat
    await user.save()
    logger.success("RAT Token successfully updated!")
    return res.status(201).json({ message: 'Rat token updated successfully' })
  } catch (err) {
    logger.error("Couldn't update the rat - ", err)
    res.status(500).json({ message: 'Error updating rat token' })
  }
}