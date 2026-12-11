import { logger } from '../lib/logger.js'
import { hash, compare } from 'bcrypt'
import pkg from 'jsonwebtoken'
const { sign } = pkg
import User from '../models/user.js'
import UserData from '../models/userData.js'
import { validateSignup, validateLogin } from '../lib/validation.js'

export async function signup(req, res) {
  const { value, error: validationError } = validateSignup(req.body)
  if (validationError) {
    return res.status(400).json({ message: validationError })
  }

  try {
    const hashedPassword = await hash(value.password, 10)

    // Creating the user object
    const user = new User({
      nickname: value.nickname,
      email: value.email,
      password: hashedPassword,
      createdAt: new Date().toISOString()
    })

    const userData = new UserData({
      userId: user._id,
      lastUpdated: new Date().toISOString(),
    })

    await user.save();
    await userData.save()
    res.status(201).json({ message: 'User created!' });
    } catch (error) { 
      logger.error("Error creating user: ", error)
      res.status(500).json({ error: error.message || 'Error creating user.' })
    }
  }
    



// LOGIN
export async function login(req, res) {
  const { value, error: validationError } = validateLogin(req.body)
  if (validationError) {
    return res.status(400).json({ message: validationError })
  }

  try {
    // Find user through email check
    const user = await User.findOne({ email: value.email })
    if (!user) {
      return res.status(401).json({ message: 'User not found!' })
    }    

    // Checking the password
    const validPassword = await compare(value.password, user.password)
    if (!validPassword) {
      return res.status(401).json({ message: 'Incorrect email and/or password!' });
    }

    // All good? Sending the token
    res.status(200).json({
      userId: user._id,
      token: sign(
        {
          userId: user._id,
          nickname: user.nickname
        },
        process.env.JWT_SECRET,
        { expiresIn: '336h' }
      )
    })
  } catch (error) {
    res.status(500).json({ error: error.message || 'Login failed.' });
  }
}