import browserProcess from 'process/browser'
import { Buffer } from 'buffer'

globalThis.process ??= browserProcess
globalThis.Buffer ??= Buffer
globalThis.global ??= globalThis
