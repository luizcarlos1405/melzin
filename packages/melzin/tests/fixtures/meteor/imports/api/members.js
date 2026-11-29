// Server code that only the app loads: no view imports it, so Melzin never resolves `meteor/*`.
import { Mongo } from 'meteor/mongo'

export const Members = new Mongo.Collection('members')
