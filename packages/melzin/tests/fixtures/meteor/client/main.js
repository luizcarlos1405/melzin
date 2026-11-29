// The app's client entry: Meteor's Rspack build starts here. Melzin never loads it.
import { mount } from 'svelte'
import { Meteor } from 'meteor/meteor'
import MembersPage from '/imports/ui/MembersPage.svelte'
import './main.css'

Meteor.startup(() => {
  mount(MembersPage, { target: document.getElementById('app') })
})
