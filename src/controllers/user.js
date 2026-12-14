import { logger } from '../lib/logger.js'
import { hash, hashSync, compare } from 'bcrypt'
import pkg from 'jsonwebtoken'
const { sign } = pkg
import User from '../models/user.js'
import UserData from '../models/userData.js'
import { validateSignup, validateLogin } from '../lib/validation.js'

// compared against when the email doesn't exist, so "unknown email" takes as long as "wrong password"
const DUMMY_HASH = hashSync('dummy-password-for-timing', 10)

// mongoose-unique-validator throws a ValidationError (kind 'unique'), the raw index throws 11000 if two signups race
const isDuplicateEmail = (error) => error?.code === 11000 || error?.errors?.email?.kind === 'unique'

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
      createdAt: new Date()
    })

    const userData = new UserData({
      userId: user._id,
      lastUpdated: new Date(),
    })

    // validate first so a duplicate email is caught before anything gets written
    await user.validate()

    // UserData first, then User: if the account can't be saved we roll the data back.
    // The other way around could leave an account with no data behind (every data route 404s and the email stays taken)
    await userData.save()
    try {
      await user.save({ validateBeforeSave: false }) // validated just above, the unique index still guards races
    } catch (saveError) {
      await UserData.deleteOne({ userId: user._id }).catch((rollbackError) => {
        logger.error('Rollback of UserData failed, orphaned doc for user ' + user._id + ': ', rollbackError)
      })
      throw saveError
    }

    res.status(201).json({ message: 'User created!' });
  } catch (error) {
    if (isDuplicateEmail(error)) {
      return res.status(409).json({ message: 'An account with this email already exists.' })
    }
    logger.error("Error creating user: ", error)
    res.status(500).json({ message: 'Error creating user.' })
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

    // Same message and same bcrypt work whether the email exists or not, so it can't be used to enumerate accounts
    const validPassword = await compare(value.password, user ? user.password : DUMMY_HASH)
    if (!user || !validPassword) {
      return res.status(401).json({ message: 'Incorrect email and/or password!' })
    }

    // All good? Sending the token
    // tokenVersion is checked in auth.js, bump it on the User to log out every device at once
    res.status(200).json({
      userId: user._id,
      token: sign(
        {
          userId: user._id,
          nickname: user.nickname,
          tokenVersion: user.tokenVersion ?? 0
        },
        process.env.JWT_SECRET,
        { expiresIn: '672h' } // 28 days
      )
    })
  } catch (error) {
    logger.error('Login failed: ', error)
    res.status(500).json({ message: 'Login failed.' })
  }
}