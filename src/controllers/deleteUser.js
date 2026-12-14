import { compare } from 'bcrypt'
import User from '../models/user.js'
import UserData from '../models/userData.js'
import { logger } from '../lib/logger.js'

export const deleteUser = async (req, res) => {

  
  try {
    const deletingUserProfile = await User.findById(req.auth.userId)

    if (!deletingUserProfile) {
      return res.status(404).json({ message: 'User not found.' })
    }

    // typeof check: bcrypt's compare throws on anything that isn't a string
    const password = req.body?.password
    if (typeof password !== 'string' || !password) {
      return res.status(400).json({ message: 'You must enter a password for this operation.' });
    }

    const validPassword = await compare(password, deletingUserProfile.password)
    if (!validPassword) {
      return res.status(401).json({ message: 'Incorrect password!' })
    }

    // Data first, then the account. If something fails in between, the account still exists so the user can simply retry.
    // No 404 when the data doc is missing (half-created account): deleteOne just does nothing and the account still goes away.
    await UserData.deleteOne({ userId: req.auth.userId })
    await deletingUserProfile.deleteOne()

    res.status(200).json({ message: 'User and user data successfully deleted.' })

  } catch (error) {
    logger.error("Couldn't delete user account: ", error)
    res.status(500).json({ message: 'Error deleting your account.' })
  }
}