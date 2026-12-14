import lodash from 'lodash'
const { mergeWith } = lodash
import { fetchReputationData } from './emblemFetchSoT.js'
import unlocks from './../unlocks.json' with { type: 'json' }

const factionOrder = [
  'TallTales',
  'BilgeRats',
  'GoldHoarders',
  'OrderOfSouls',
  'MerchantAlliance',
  'AthenasFortune',
  'ReapersBones',
  'HuntersCall',
  'SeaDogs',
  'CreatorCrew',
  'PirateLord',
  'Flameheart',
]

// --- unlocks index ---
// unlocks.json never changes at runtime, so each of its emblem arrays gets indexed by DisplayName once (on first use)
// instead of being searched emblem by emblem on every refresh. First entry wins, same as the old .find().
const unlockIndexes = new WeakMap()
const getUnlockIndex = (unlockEmblems) => {
  let index = unlockIndexes.get(unlockEmblems)
  if (!index) {
    index = new Map()
    for (const unlock of unlockEmblems) {
      if (!index.has(unlock.DisplayName)) index.set(unlock.DisplayName, unlock)
    }
    unlockIndexes.set(unlockEmblems, index)
  }
  return index
}
// ----------------------

// --- Trimming  ---
const cleanEmblem = (e) => {
  const cleaned = {};
  
  if (e.DisplayName) cleaned.DisplayName = e.DisplayName;
  if (e.Description) cleaned.Description = e.Description;
  if (e.image) cleaned.image = e.image; 
  
  if (e.Completed !== undefined) cleaned.Completed = e.Completed;
  if (e.Grade !== undefined) cleaned.Grade = e.Grade;
  if (e.MaxGrade !== undefined) cleaned.MaxGrade = e.MaxGrade; 
  if (e.Value !== undefined) cleaned.Value = e.Value;
  if (e.Threshold !== undefined) cleaned.Threshold = e.Threshold;
  if (e.HasScalar !== undefined) cleaned.HasScalar = e.HasScalar;

  // Preserve custom pipeline properties
  if (e.rewardType) cleaned.rewardType = e.rewardType;
  if (e.reward) cleaned.reward = e.reward;
  if (e.reward_graded) cleaned.reward_graded = e.reward_graded;
  if (e.scoreLevel) cleaned.scoreLevel = e.scoreLevel;

  return cleaned;
};

const trimSoTData = (data) => {
  const cleanedData = {}

  for (const [factionKey, factionData] of Object.entries(data)) {
    if (typeof factionData !== 'object' || factionData === null) continue

    cleanedData[factionKey] = {}

    if (factionData.Level !== undefined) cleanedData[factionKey].Level = factionData.Level
    if (factionData.EmblemsTotal !== undefined) cleanedData[factionKey].EmblemsTotal = factionData.EmblemsTotal
    if (factionData.EmblemsUnlocked !== undefined) cleanedData[factionKey].EmblemsUnlocked = factionData.EmblemsUnlocked

    if (factionData.Campaigns) {
      cleanedData[factionKey].Campaigns = {}
      for (const [campKey, campData] of Object.entries(factionData.Campaigns)) {
        const cleanedCamp = {}
        
        if (campData.Title) cleanedCamp.Title = campData.Title
        if (campData.Desc) cleanedCamp.Desc = campData.Desc
        if (campData.EmblemsTotal) cleanedCamp.EmblemsTotal = campData.EmblemsTotal
        if (campData.EmblemsUnlocked) cleanedCamp.EmblemsUnlocked = campData.EmblemsUnlocked

        if (Array.isArray(campData.Emblems)) {
          cleanedCamp.Emblems = campData.Emblems.map(cleanEmblem)
        }
        cleanedData[factionKey].Campaigns[campKey] = cleanedCamp
      }
    }

    if (factionData.Emblems) {
      if (Array.isArray(factionData.Emblems)) {
        cleanedData[factionKey].Emblems = factionData.Emblems.map(cleanEmblem)
      } else if (Array.isArray(factionData.Emblems.Emblems)) {
        cleanedData[factionKey].Emblems = {
          Emblems: factionData.Emblems.Emblems.map(cleanEmblem)
        }
      }
    }
  }
  return cleanedData
}
// ------------------------

export async function emblemUpdate(ratToken) {
  // their api is sometimes down (would you believe that). fetchReputationData turns timeouts/5xx into a { statusCode: 503 } error for us
  const data = await fetchReputationData(ratToken)

  if (!data || Object.keys(data).length === 0) {
    throw new Error('No commendation data returned.')
  }

  // 1. Trim the raw payload
  const trimmedData = trimSoTData(data)

  // 2. Merge clean data with unlocks.json
  const mergeEmblems = (objValue, srcValue) => {
    if (Array.isArray(objValue) && Array.isArray(srcValue)) {
      const unlockIndex = getUnlockIndex(srcValue)
      return objValue.map(emblem => {
        const match = unlockIndex.get(emblem.DisplayName)
        return match ? { ...emblem, ...match } : emblem
      })
    }
  }

  const mergedData = mergeWith({}, trimmedData, unlocks, mergeEmblems)

  // 3. Sort the factions
  const sortedData = Object.fromEntries(
    Object.entries(mergedData).sort(([a], [b]) => {
      const indexA = factionOrder.indexOf(a)
      const indexB = factionOrder.indexOf(b)
      return (indexA === -1 ? Infinity : indexA) - (indexB === -1 ? Infinity : indexB)
    })
  )

  return sortedData
}