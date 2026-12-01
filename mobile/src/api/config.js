import AsyncStorage from '@react-native-async-storage/async-storage'
import { Platform } from 'react-native'
import { STORAGE_KEYS } from '../constants'

const envApiUrl =
  typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL
    ? String(process.env.EXPO_PUBLIC_API_URL).trim()
    : ''

const envMockFlag =
  typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_USE_MOCK !== undefined
    ? String(process.env.EXPO_PUBLIC_USE_MOCK).trim().toLowerCase() === 'true'
    : false

export const DEFAULT_API_BASE_URL =
  envApiUrl || (Platform.OS === 'android' ? 'http://10.0.2.2:8000' : 'http://localhost:8000')

export let API_BASE_URL = DEFAULT_API_BASE_URL
export let WS_BASE_URL = API_BASE_URL.replace(/^http/, 'ws')
export const DEFAULT_TIMEOUT_MS = 15000
export let USE_MOCK = envMockFlag

export function getApiBaseUrl() {
  return API_BASE_URL
}

export function getWsBaseUrl() {
  return API_BASE_URL.replace(/^http/, 'ws')
}

export function isMockMode() {
  return USE_MOCK
}

export async function loadRuntimeConfig() {
  try {
    const [storedUrl, storedMock] = await Promise.all([
      AsyncStorage.getItem(STORAGE_KEYS.API_URL),
      AsyncStorage.getItem(STORAGE_KEYS.USE_MOCK),
    ])
    if (storedUrl && storedUrl.trim()) {
      API_BASE_URL = storedUrl.trim().replace(/\/+$/, '')
      WS_BASE_URL = API_BASE_URL.replace(/^http/, 'ws')
    }
    if (storedMock === 'true' || storedMock === 'false') {
      USE_MOCK = storedMock === 'true'
    }
  } catch {
    // Keep defaults if AsyncStorage is unavailable
  }
  return {
    apiBaseUrl: API_BASE_URL,
    wsBaseUrl: getWsBaseUrl(),
    useMock: USE_MOCK,
  }
}

export async function setRuntimeConfig({ apiBaseUrl, useMock }) {
  if (typeof apiBaseUrl === 'string' && apiBaseUrl.trim()) {
    const clean = apiBaseUrl.trim().replace(/\/+$/, '')
    API_BASE_URL = clean
    WS_BASE_URL = clean.replace(/^http/, 'ws')
    await AsyncStorage.setItem(STORAGE_KEYS.API_URL, clean)
  }
  if (typeof useMock === 'boolean') {
    USE_MOCK = useMock
    await AsyncStorage.setItem(STORAGE_KEYS.USE_MOCK, String(useMock))
  }
  return {
    apiBaseUrl: API_BASE_URL,
    wsBaseUrl: getWsBaseUrl(),
    useMock: USE_MOCK,
  }
}
