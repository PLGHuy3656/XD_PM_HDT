export { Colors, RoleColors, RoleLabels, default as ColorsDefault } from './Colors'

export const STORAGE_KEYS = {
  TOKEN: 'swiftletcare_token',
  USER: 'swiftletcare_user',
  API_URL: 'swiftletcare_api_url',
  USE_MOCK: 'swiftletcare_use_mock',
  NOTIFICATION_SETTINGS: 'nestmate_notification_settings',
}

export const ROLES = {
  FARM_OWNER: 'FARM_OWNER',
  TECHNICIAN: 'TECHNICIAN',
  ADMIN: 'ADMIN',
}

export const ALERT_SEVERITY = {
  CRITICAL: 'CRITICAL',
  WARNING: 'WARNING',
  INFO: 'INFO',
}

export const ALERT_STATUS = {
  OPEN: 'OPEN',
  ACKNOWLEDGED: 'ACKNOWLEDGED',
  INVESTIGATING: 'INVESTIGATING',
  RESOLVED: 'RESOLVED',
}
