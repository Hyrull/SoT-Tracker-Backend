import { Schema, model } from 'mongoose'
import mongooseUniqueValidator from 'mongoose-unique-validator'

const userSchema = Schema({
  nickname: { type: String, required: true, trim: true, maxlength: 32 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
  password: { type: String, required: true },
  ratToken: { type: String, required: false },
  // used to be a String holding an ISO date. Old docs keep the string in the DB until rewritten, mongoose casts it to a Date when reading
  createdAt: { type: Date, required: true },
  // checked in auth.js. $inc it to log the user out of every device
  tokenVersion: { type: Number, default: 0 },
})

userSchema.plugin(mongooseUniqueValidator)

export default model('User', userSchema)