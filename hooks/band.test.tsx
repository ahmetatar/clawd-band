import { expect, test } from 'claude-code/testing'

const BAND = {
  plugin: 'clawd-band',
  component: 'AbovePrompt',
  requestId: 'band',
  surface: 'terminal',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 12,
    bodyColumns: 60,
    scroll: { offset: 0, bodyRows: 12 },
    view: {},
  },
} as const

test('Clawd draws as a raster of the band width', async ($, on) => {
  const ui = await $.ui.mount(BAND)
  const raster = await ui.find({ type: 'Raster' })
  expect(raster).toBeTruthy()
  const props = (raster as unknown as { props: { columns: number; rows: number; cells: string } }).props
  expect(props.columns).toBe(60)
  expect(props.rows).toBe(5)
  const bytes = atob(props.cells)
  expect(bytes.length).toBe(60 * 5 * 12)
  await ui.unmount()
})
