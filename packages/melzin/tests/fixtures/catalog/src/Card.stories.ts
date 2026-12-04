// The view comes through the config's alias and its folder's index, as the frames import it.
import { Card } from '$lib'

const meta = { component: Card }
export default meta

export const Plain = { args: { title: 'Plans' } }
export const Loud = { args: { title: 'Plans', tone: 'loud' } }
