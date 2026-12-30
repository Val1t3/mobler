// @vitest-environment node
import { createServer, request, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { ClaudeError, type ClaudeRequest } from './claude-cli'
import { createHandler } from './handler'

const room = { length: 400, width: 300, height: 250 }
const photos = [{ mediaType: 'image/jpeg', data: 'AAAA' }]
const corners = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }]
const analysis = { orientation: 'The window is on top.', shape: { corners, explanation: 'Seen as a rectangle.' }, items: [], measurements: [] }
const generated = { furniture: [], windows: [], doors: [], walls: [] }

const ask = vi.fn<(request: ClaudeRequest<unknown>) => Promise<unknown>>()
let server: Server
let port: number
/** Where the calls seem to come from, when it is not this computer. */
let remoteAddress: string | undefined

beforeEach(async () => {
  remoteAddress = undefined
  ask.mockReset()
  // The fake answers whatever the schema is; the real one is typed by it.
  const handler = createHandler(ask as Parameters<typeof createHandler>[0])
  server = createServer((req, res) => {
    if (remoteAddress) Object.defineProperty(req.socket, 'remoteAddress', { value: remoteAddress })
    void handler(req, res)
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  port = (server.address() as AddressInfo).port
})

afterEach(() => {
  vi.unstubAllEnvs()
  server.close()
})

interface Call {
  path?: string
  method?: string
  body?: unknown
  headers?: Record<string, string>
  signal?: AbortSignal
}

/** Calls the relay with node:http: unlike fetch, it can send any Host and Origin. */
function call({ path = '/analyze', method = 'POST', body = { room, photos, catalog: [] }, headers, signal }: Call = {}) {
  return new Promise<{ status: number | undefined; body: unknown }>((resolve, reject) => {
    const own = { 'Content-Type': 'application/json', Host: `localhost:${port}`, Origin: `http://localhost:${port}` }
    const req = request({ host: '127.0.0.1', port, path, method, headers: { ...own, ...headers }, signal }, (res) => {
      let text = ''
      res.on('data', (chunk) => (text += chunk)).on('end', () => resolve({ status: res.statusCode, body: JSON.parse(text) }))
    })
    req.on('error', reject)
    req.end(typeof body === 'string' ? body : JSON.stringify(body))
  })
}

describe('the relay', () => {
  it('analyzes the photos', async () => {
    ask.mockResolvedValue(analysis)
    expect(await call()).toEqual({ status: 200, body: analysis })
    expect(ask.mock.calls[0][0]).toMatchObject({ photos, prompt: expect.stringContaining('Length (x): 400 cm. Width (y): 300 cm.') })
  })

  it('gives Claude the walls confirmed by the user, not the shape it saw', async () => {
    ask.mockResolvedValue(generated)
    const outline = [[0, 0], [400, 0], [400, 150], [250, 300], [0, 300]]
    await call({ path: '/generate', body: { room, photos, outline, analysis, measurements: [], owned: [] } })
    const { prompt } = ask.mock.calls[0][0]
    expect(prompt).toContain('- wall 1: from (0, 0) to (400, 0), 400 long, its outer face towards the top of the plan; a piece with its back against it has rotation 0')
    expect(prompt).toContain('- wall 3: from (400, 150) to (250, 300), 212.1 long, its outer face towards the ')
    expect(prompt).toContain('has rotation 135')
    expect(prompt).not.toContain('Seen as a rectangle.')
  })

  it('generates the room, with the first answer and the measurements in the prompt', async () => {
    ask.mockResolvedValue(generated)
    const outline = corners.map(({ x, y }) => [x, y])
    const measurements = [{ itemKey: 'desk', dimension: 'width', value: 143.5 }]
    expect(await call({ path: '/generate', body: { room, photos, outline, analysis, measurements, owned: [] } })).toEqual({ status: 200, body: generated })
    const { prompt } = ask.mock.calls[0][0]
    expect(prompt).toContain('The window is on top.')
    expect(prompt).toContain('143.5')
  })

  it('looks for the furniture of the user in the photos, then uses the pieces they confirmed as they are', async () => {
    ask.mockResolvedValue(analysis)
    await call({ body: { room, photos, catalog: [{ id: 'm-1', name: 'Blue "sofa"', category: 'seating', size: [210, 92, 80], color: '#6f97c4' }] } })
    expect(ask.mock.calls[0][0].prompt).toContain('- id "m-1": "Blue \\"sofa\\"", seating, 210 × 92 × 80, #6f97c4')
    const outline = corners.map(({ x, y }) => [x, y])
    const items = [{ key: 'sofa', kind: 'furniture', name: 'Sofa', description: '', location: '', catalogId: 'm-9' }]
    const owned = [{ itemKey: 'sofa', name: 'Corner', shape: 'angle', size: [260, 180, 85], seatDepth: 95, returnSide: 'left' }]
    expect((await call({ path: '/generate', body: { room, photos, outline, analysis: { ...analysis, items }, measurements: [], owned } })).status).toBe(200)
    const { prompt } = ask.mock.calls[1][0]
    expect(prompt).toContain('- key "sofa": "Corner", angle, 260 × 180 × 85, seat 95 deep, return on the left of the plan at rotation 0')
    // Claude may have proposed another piece than the one the user confirmed.
    expect(prompt).not.toContain('m-9')
  })

  it('details several pieces of a room at once', async () => {
    const looks = { pieces: [] }
    ask.mockResolvedValue(looks)
    const piece = { id: 'm-1', name: 'Desk', description: 'Wooden, by the window', size: [120, 60, 75], shape: 'box', seatDepth: 90, returnSide: 'right' }
    expect(await call({ path: '/looks', body: { photos, pieces: [piece] } })).toEqual({ status: 200, body: looks })
    expect(ask.mock.calls[0][0].prompt).toContain('- id "m-1": "Desk", 120 × 60 × 75 cm (width × depth × height). Seen from above, it fits a rectangle. Seen in the photos: "Wooden, by the window"')
    expect((await call({ path: '/looks', body: { photos, pieces: Array(9).fill(piece) } })).status).toBe(400)
  })

  it('describes a piece of furniture, from what is known of it', async () => {
    const described = { name: 'Desk' }
    ask.mockResolvedValue(described)
    const request = { photos, subject: 'the "desk"', size: [120, null, 75], outline: null, correction: null }
    expect(await call({ path: '/furniture', body: request })).toEqual({ status: 200, body: described })
    const { prompt, photos: sent } = ask.mock.calls[0][0]
    expect(sent).toEqual(photos)
    expect(prompt).toContain('The user calls it "the \\"desk\\""')
    expect(prompt).toContain('Width: 120 cm. Height: 75 cm. The user measured this')
    expect(prompt).toContain('Estimate the depth from the photos')
    expect(prompt).not.toContain('Seen from above')
    expect(prompt).not.toContain('asks for this change')
  })

  it('corrects the look of a piece without its photos, within its outline', async () => {
    ask.mockResolvedValue({})
    const look = [{ type: 'ellipsoid', material: 'fabric', at: [0, 0, 0], size: [10, 10, 10], name: 'cushion' }]
    const request = {
      photos: [],
      subject: '',
      size: [260, 180, 85],
      outline: { shape: 'angle', seatDepth: 95, returnSide: 'left' },
      correction: { look, color: '#aa8855', instruction: 'Two cushions' },
    }
    expect((await call({ path: '/furniture', body: request })).status).toBe(200)
    const { prompt } = ask.mock.calls[0][0]
    expect(prompt).toMatch(/^Width: 260 cm/)
    expect(prompt).toContain('a corner sofa whose seat is 95 cm deep, with a backrest along the back and along the left side')
    expect(prompt).toContain('"name":"cushion"')
    expect(prompt).toContain('#aa8855 as its main color')
    expect(prompt).toContain('The user asks for this change: "Two cushions"')
  })

  it.each<[string, number, Call]>([
    ['another site', 403, { headers: { Origin: 'https://example.com' } }],
    ['a page without origin', 403, { headers: { Origin: 'null' } }],
    ['a domain pointed at this computer', 403, { headers: { Host: 'evil.test', Origin: 'http://evil.test' } }],
    ['a form', 415, { headers: { 'Content-Type': 'text/plain' } }],
    ['another method', 405, { method: 'PUT' }],
    ['an unknown path', 404, { path: '/other' }],
    ['a text that is not JSON', 400, { body: '{' }],
    ['no photo', 400, { body: { room, photos: [] } }],
    ['a photo that is not base64', 400, { body: { room, photos: [{ mediaType: 'image/jpeg', data: '<svg>' }] } }],
    ['walls that cross', 400, { path: '/generate', body: { room, photos, outline: [[0, 0], [400, 300], [400, 0], [0, 300]], analysis, measurements: [] } }],
    ['a piece without photos nor look', 400, { path: '/furniture', body: { photos: [], subject: '', size: [null, null, null], outline: null, correction: null } }],
    ['too large a body', 413, { body: ' '.repeat(33_000_001) }],
  ])('refuses %s', async (_, status, options) => {
    const answer = await call(options)
    expect(answer).toEqual({ status, body: { error: expect.any(String) } })
    expect(ask).not.toHaveBeenCalled()
  })

  it('refuses another computer', async () => {
    remoteAddress = '172.18.0.1'
    expect((await call()).status).toBe(403)
    expect(ask).not.toHaveBeenCalled()
  })

  it('takes the calls that come through the port of Docker, from its own page only', async () => {
    vi.stubEnv('MOBLER_DOCKER', '1')
    remoteAddress = '172.18.0.1'
    ask.mockResolvedValue(analysis)
    expect((await call()).status).toBe(200)
    expect((await call({ headers: { Origin: 'https://example.com' } })).status).toBe(403)
    expect((await call({ headers: { Host: 'evil.test', Origin: 'http://evil.test' } })).status).toBe(403)
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it('gives the reason of a failure', async () => {
    ask.mockRejectedValueOnce(new ClaudeError('Not signed in.')).mockRejectedValueOnce(new Error('secret detail'))
    expect(await call()).toEqual({ status: 502, body: { error: 'Not signed in.' } })
    expect(await call()).toEqual({ status: 500, body: { error: 'The local server failed unexpectedly.' } })
  })

  it('works on one room at a time, and stops when the browser leaves', async () => {
    // The first call never ends by itself, as a process slow to stop.
    ask.mockReturnValueOnce(new Promise(() => {}))
    const controller = new AbortController()
    const first = call({ signal: controller.signal })
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1))
    expect((await call()).status).toBe(409)

    controller.abort()
    await expect(first).rejects.toThrow()
    await vi.waitFor(() => expect(ask.mock.calls[0][0].signal.aborted).toBe(true))
    ask.mockResolvedValue(analysis)
    expect((await call()).status).toBe(200)
  })
})
