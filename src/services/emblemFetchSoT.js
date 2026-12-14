import { logger } from '../lib/logger.js'
import axios from 'axios'

const API_URL = 'https://www.seaofthieves.com/api/profilev2/reputation'
const UPSTREAM_TIMEOUT = 10 * 1000 // 10s, SoT's API sometimes just hangs

/**
 * Fetch reputation data from the API
 * @param {string} ratToken - The value for the "rat" cookie
 * @returns {Promise<object>} - The reputation data
 */

export const fetchReputationData = async (ratToken) => {
  logger.info('Fetching reputation data...')
  try {
    const response = await axios.get(API_URL, {
      headers: {
        'Cookie': `rat=${ratToken}`,
        'Referer': 'https://www.seaofthieves.com/',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/110.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,image/apng,*/*;q=0.8',
        'Connection': 'keep-alive'
      },
      maxRedirects: 0,
      timeout: UPSTREAM_TIMEOUT,
    })

    return response.data
  } catch (err) {
    if (err.response && err.response.status === 302 && err.response.headers.location?.includes('/logout')) 
      {
        logger.warn('Redirect loop detected! Out of date rat token.')
        throw { type: 'InvalidRatToken', message: 'Invalid rat token, please update it.' }
      } else {
      // Never rethrow the raw axios error: it carries the request config, including the rat cookie, and ends up in logs
      logger.error(`Error fetching reputation data: ${err.message} (Status: ${err.response?.status})`)

      // timeout or 5xx = SoT's API is down. statusCode lets the controller answer with a 503
      if (err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT' || err.response?.status >= 500) {
        throw { type: 'FetchError', statusCode: 503, message: 'SoT API Down' }
      }
      throw { type: 'FetchError', message: 'Error fetching commendation data.' }
    }
  }
}