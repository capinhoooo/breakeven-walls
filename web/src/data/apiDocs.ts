export const SAMPLE = {
  mint: '3giek4YMpTKQn214YoNL31Xf5cE7o8ePP7Ekg6W6pump',
  wallet: 'EviWc5PDgEYQURUg7KFtBKULSzoNT8o33oJzS6Ru7eYj',
  week: '2026-W50',
}

export type Method = 'GET' | 'POST'

export interface Param {
  name: string
  in: 'path' | 'query' | 'body'
  type: string
  required?: boolean
  desc: string
}

export interface Endpoint {
  id: string
  method: Method
  path: string
  title: string
  desc: string
  params?: Param[]
  limit?: string
  /** Path with sample values; when set, the page can call it live. */
  tryPath?: string
  returns: string
  /** Not JSON (image or event stream); shown as a link or curl only. */
  raw?: 'image' | 'stream'
}

