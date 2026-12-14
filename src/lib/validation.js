const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PASSWORD_REGEX = /^(?=.*[A-Z])(?=.*\d).{6,}$/
const NICKNAME_MAX = 32
const EMAIL_MAX = 254
const PASSWORD_MAX_BYTES = 72 // bcrypt silently truncates beyond this
const PIN_FIELD_MAX = 100 // longest emblem name today is ~55 chars, campaign keys ~30

const isString = (v) => typeof v === 'string'

export function validateEmail(value) {
  if (!isString(value)) return { error: 'Email is required.' }
  const email = value.trim().toLowerCase()
  if (email.length > EMAIL_MAX || !EMAIL_REGEX.test(email)) return { error: 'A valid email is required.' }
  return { value: email }
}

export function validateSignup(body) {
  if (!body || typeof body !== 'object') return { error: 'Invalid request body.' }

  const email = validateEmail(body.email)
  if (email.error) return email

  if (!isString(body.nickname)) return { error: 'Nickname is required.' }
  const nickname = body.nickname.trim()
  if (nickname.length < 1 || nickname.length > NICKNAME_MAX) {
    return { error: `Nickname must be between 1 and ${NICKNAME_MAX} characters.` }
  }

  if (!isString(body.password) || !PASSWORD_REGEX.test(body.password)) {
    return { error: 'Password must contain at least one capitalized character, one number and six characters.' }
  }
  if (Buffer.byteLength(body.password, 'utf8') > PASSWORD_MAX_BYTES) {
    return { error: `Password must be at most ${PASSWORD_MAX_BYTES} bytes.` }
  }

  return { value: { email: email.value, nickname, password: body.password } }
}

export function validateLogin(body) {
  if (!body || typeof body !== 'object') return { error: 'Invalid request body.' }

  const email = validateEmail(body.email)
  if (email.error) return email

  if (!isString(body.password) || body.password.length === 0 || Buffer.byteLength(body.password, 'utf8') > PASSWORD_MAX_BYTES) {
    return { error: 'A valid password is required.' }
  }

  return { value: { email: email.value, password: body.password } }
}

// pinned body: emblem always required, faction only when adding. campaign is optional and left out entirely when empty
export function validatePinned(body, { requireFaction = true } = {}) {
  if (!body || typeof body !== 'object') return { error: 'Invalid request body.' }

  const { faction, emblem, campaign } = body
  const isValid = (v) => isString(v) && v.length > 0 && v.length <= PIN_FIELD_MAX

  if (!isValid(emblem)) return { error: 'Missing or invalid field: emblem is required.' }
  if (faction !== undefined && faction !== null && !isValid(faction)) return { error: 'Invalid field: faction.' }
  if (requireFaction && !isValid(faction)) return { error: 'Missing required fields!' }
  if (campaign !== undefined && campaign !== null && !isValid(campaign)) return { error: 'Invalid field: campaign.' }

  return { value: { faction: faction || undefined, emblem, campaign: campaign || undefined } }
}
