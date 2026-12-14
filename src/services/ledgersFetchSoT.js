import axios from 'axios'
import { logger } from '../lib/logger.js'

const API_URL = 'https://www.seaofthieves.com/api/ledger/global'
const UPSTREAM_TIMEOUT = 10 * 1000 // 10s, SoT's API sometimes just hangs

/**
 * Fetch reputation data from the API
 * @param {string} ratToken - The value for the "rat" cookie
 * @returns {Promise<object>} - The reputation data
 */

export const fetchLedgersData = async (ratToken, faction) => {
  logger.info('Fetching ledger data for faction:', faction)
  try {
    const response = await axios.get(`${API_URL}/${faction}`, {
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
    if (err.response && err.response.status === 302 && err.response.headers.location?.includes('/logout')
    ) {
      logger.warn('Redirect loop detected! Out of date rat token?')
      throw { type: 'InvalidRatToken', message: 'Invalid rat token, please update it.' }
      } else {
      // message + status only: logging the whole axios error would print the rat cookie
      logger.error(`Error fetching ledger data for ${faction}: ${err.message} (Status: ${err.response?.status})`)
      throw { type: 'FetchError', message: 'Error fetching ledger data.' }
    }
  }
}