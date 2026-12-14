import { logger } from '../lib/logger.js'
import { decrypt } from '../lib/crypto.js'

import User from '../models/user.js'
import UserData from '../models/userData.js'

import { emblemUpdate } from '../services/emblemUpdate.js'
// import { ledgersUpdate } from '../services/ledgersUpdate.js'
import { profOverviewUpdate } from '../services/profOverviewUpdate.js'
import { calculateAndSaveScore } from '../services/calculateAndSaveScore.js'

const UPDATE_COOLDOWN = 60 * 1000 // 1 minute between two successful refreshes



export const dataUpdate = async (req, res) => {
  try {
    // independent lookups, no need to wait for one before the other
    const [user, userData] = await Promise.all([
      User.findById(req.auth.userId),
      UserData.findOne({ userId: req.auth.userId })
    ])
    if (!user) return res.status(404).json({ message: 'Please log out and log in again.' })
    if (!userData) return res.status(404).json({ message: 'Your local data was not found' })

    const ratToken = user.ratToken
    if (!ratToken) return res.status(400).json({ message: 'No RAT token found.' })

    // decrypt() returns null on a bad key / corrupted value. Stop here, otherwise "rat=null" gets sent to SoT
    const decryptedRat = decrypt(ratToken)
    if (!decryptedRat) {
      logger.error(`Couldn't decrypt the RAT token of user ${req.auth.userId}`)
      return res.status(400).json({ message: 'Your RAT token could not be read. Please enter it again.' })
    }

    // Cooldown so a double-click (or a script) can't hammer SoT from our IP.
    // Skipped while the account has no data yet, so the very first sync never has to wait.
    if (userData.sotData?.size && userData.lastUpdated) {
      const waitMs = UPDATE_COOLDOWN - (Date.now() - userData.lastUpdated.getTime())
      if (waitMs > 0) {
        const waitSeconds = Math.ceil(waitMs / 1000)
        res.set('Retry-After', String(waitSeconds))
        return res.status(429).json({ error: `Please wait ${waitSeconds}s before refreshing again.` })
      }
    }


      // Calling the services to update it all
    const [commendations, overview] = await Promise.all([
      emblemUpdate(decryptedRat),
      // ledgersUpdate(decryptedRat),
      profOverviewUpdate(decryptedRat)
    ])

    // Updating commendations data
    userData.sotData = commendations

    // Failproof, in case the user has no ledgers or overview yet
    if (!userData.sotLedgers) userData.sotLedgers = new Map()
    if (!userData.overview) userData.overview = new Map()
    if (!userData.score) userData.score = { current: 0, maximum: 0 }


    // Updating ledgers data
    // for (const [faction, data] of Object.entries(ledgers)) {
    //   userData.sotLedgers.set(faction, data)
    // }
    userData.lastUpdated = new Date()

    // Updating overview data
    userData.overview = overview

    // Updating achievement score
    await calculateAndSaveScore(userData)

    await userData.save()

    logger.success('SoT Data refreshed successfully!')

    res.status(201).json({ 
      message: 'Data updated successfully!',
      score: userData.score // not sure i'll use this in the frontend because of how i structured react (score will be a useContext, rest is called in a page) but who knows
    })
  } catch (err) {
    // message only: never log the whole error object, upstream errors can carry the RAT cookie in their request config
    logger.error('Error in dataUpdate:', err?.message || err)

    if (err.statusCode) {
      // sometimes SoT's API fails and that part is to let us know about it
      return res.status(err.statusCode).json({ 
        error: err.message,
        isUpstream: true
      })
    }

    if (err.type === 'InvalidRatToken') {
      res.status(401).json({ error: err.message })
    } else if (err.type === 'FetchError') {
      res.status(500).json({ error: err.message })
    } else {
      res.status(500).json({ error: 'An unknown error occurred.' })
    }
  }
}