import { mount } from 'nsh'
import { Window } from 'nsh/desktop'
import { Shell } from './src/Shell'

mount(() => (
  <Window
    id="main"
    title="Cordis Desktop"
    defaultSize={{ width: 1280, height: 874 }}
    minSize={{ width: 780, height: 500 }}
    defaultPosition="center"
  >
    <Shell />
  </Window>
))
