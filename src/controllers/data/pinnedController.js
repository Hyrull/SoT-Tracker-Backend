import { logger } from '../../lib/logger.js'
import { validatePinned } from '../../lib/validation.js'
import UserData from '../../models/userData.js'

const PINNED_MAX = 500 // one account can't grow its document forever
const FACTION_REGEX = /^\w+$/ // faction keys are used in a projection path below, so keep them boring

// is this emblem really in the user's data? covers the shapes trimSoTData can produce
const emblemExists = (factionData, emblem, campaign) => {
  if (!factionData) return false

  let emblems
  if (campaign) emblems = factionData.Campaigns?.[campaign]?.Emblems
  else emblems = Array.isArray(factionData.Emblems) ? factionData.Emblems : factionData.Emblems?.Emblems

  return Array.isArray(emblems) && emblems.some(e => e.DisplayName === emblem)
}

// fetching pins
export const getPinned = async (req, res) => {
  try {
    const user = await UserData.findOne({ userId: req.auth.userId }).select('pinned').lean()

    if (!user) {
      return res.status(404).json({ error: 'User not found' })
    }

    // Pinned section missing (older accounts) or empty.
    if (!user.pinned || user.pinned.length === 0) {
      return res.status(204).send() // No content
    }

    res.status(200).json({ pinned: user.pinned })
  } catch (error) {
    logger.error('Error fetching pinned:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
}






export const addPinned = async (req, res) => {
  try {
    // Checking the req has all the required fields and that they're sane
    const { value, error: validationError } = validatePinned(req.body)
    if (validationError) {
      return res.status(400).json({ error: validationError })
    }
    const { faction, emblem, campaign } = value

    if (!FACTION_REGEX.test(faction)) {
      return res.status(400).json({ error: 'Invalid field: faction.' })
    }

    // only load the one faction we need, sotData is a mess
    const user = await UserData.findOne({ userId: req.auth.userId }).select({ [`sotData.${faction}`]: 1 }).lean()

    if (!user) {
      return res.status(404).json({ error: 'User not found' })
    }

    if (!emblemExists(user.sotData?.[faction], emblem, campaign)) {
      return res.status(404).json({ error: 'This commendation was not found in your data.' })
    }

    // campaign is left out of the object when there's none, same as before (the frontend compares it strictly)
    const pin = { faction, emblem, ...(campaign && { campaign }) }

    // One atomic write instead of read -> push -> save, so two fast requests can't overwrite each other
    const updated = await UserData.findOneAndUpdate(
      {
        userId: req.auth.userId,
        pinned: { $not: { $elemMatch: { faction, emblem, campaign: campaign || null } } },
        [`pinned.${PINNED_MAX - 1}`]: { $exists: false }
      },
      { $push: { pinned: pin } },
      { returnDocument: 'after', projection: { pinned: 1 }, lean: true }
    )

    if (!updated) {
      // filter didn't match: either already pinned or the list is full
      const current = await UserData.findOne({ userId: req.auth.userId }).select('pinned').lean()
      if (!current) {
        return res.status(404).json({ error: 'User not found' })
      }

      const pinned = current.pinned || []
      if (pinned.length >= PINNED_MAX) {
        return res.status(400).json({ error: `You can't pin more than ${PINNED_MAX} commendations.` })
      }

      return res.status(409).json({
        error: 'This commendation is already pinned',
        pinned
      })
    }

    // 201 = Created
    res.status(201).json({
      message: 'Commendation pinned successfully',
      pinned: updated.pinned
    })
  } catch(error) {
    logger.error('Error adding pinned:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
}




export const removePinned = async (req, res) => {
  try {
    // Validate required fields - now requires the name
    const { value, error: validationError } = validatePinned(req.body, { requireFaction: false })
    if (validationError) {
      return res.status(400).json({ error: validationError })
    }
    const { faction, emblem, campaign } = value

    // If faction/campaign provided, match exactly (backward compatibility)
    // Otherwise, match only by emblem name
    const match = faction
      ? { faction, emblem, campaign: campaign || null } // null matches a pin saved without a campaign
      : { emblem }

    // Same idea as addPinned: the filter only matches if there's something to remove, $pull does it atomically
    const updated = await UserData.findOneAndUpdate(
      { userId: req.auth.userId, pinned: { $elemMatch: match } },
      { $pull: { pinned: match } },
      { returnDocument: 'after', projection: { pinned: 1 }, lean: true }
    )

    if (!updated) {
      const current = await UserData.findOne({ userId: req.auth.userId }).select('pinned').lean()
      if (!current) {
        return res.status(404).json({ error: 'User not found' })
      }

      // 404: Not found - item didn't exist
      return res.status(404).json({
        error: 'Pinned commendation not found',
        pinned: current.pinned || []
      })
    }

    res.status(200).json({
      message: 'Commendation unpinned successfully',
      pinned: updated.pinned
    })
  } catch(error) {
    logger.error('Error removing pinned:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
}