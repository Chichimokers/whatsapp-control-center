declare module 'pdf-parse' {
  function parse(data: Buffer, options?: Record<string, unknown>): Promise<{ text: string; [key: string]: unknown }>
  export default parse
}
