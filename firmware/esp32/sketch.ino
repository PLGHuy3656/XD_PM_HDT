#include <WiFi.h>
#include <WiFiManager.h>       // by tzapu  — https://github.com/tzapu/WiFiManager
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <Preferences.h>
#include "DHT.h"

// ============================================================================
// SWIFTLETCARE - INDUSTRIAL IOT EDGE CONTROLLER SKELETON (ESP32)
// Architecture: FreeRTOS Dual-Core SMP + Mock Sensor Abstraction Layer
// Features: WiFiManager Captive Portal (1 Wi-Fi / 1 Server), NVS Config,
//           Local Rule-Based Automation, MQTT Telemetry, Heartbeat, Auto-Reconnect
//
// CÁCH DÙNG WiFiManager:
//   - Lần đầu nạp hoặc sau khi reset: ESP32 mở AP "SwiftletCare_Config"
//     → Kết nối bằng điện thoại/laptop → Vào 192.168.4.1
//     → Chọn mạng Wi-Fi + nhập MQTT Broker Host + Device ID → Save
//   - Từ lần sau: ESP32 tự kết nối mạng đã lưu, không mở portal nữa.
//   - Muốn đổi sang Wi-Fi / Server khác: Giữ nút BOOT (GPIO 0) > 3 giây lúc cắm nguồn.
// ============================================================================

// CỜ CHUYỂN ĐỔI CHẾ ĐỘ MOCK SENSOR:
// 1 = Sử dụng Mock Sensor Layer (Chạy mô phỏng theo yêu cầu của Leader)
// 0 = Sử dụng Cảm biến phần cứng vật lý thật
#define USE_MOCK_SENSORS    0

// --- 1. PHẦN CỨNG & CHÂN ĐIỀU KHIỂN ---
#define DHTPIN              15
#define DHTTYPE             DHT22
#define SOUND_ADC_PIN       34

#define PIN_MISTING         25   // Relay 1: Máy phun sương tạo ẩm (Blue)
#define PIN_FAN             26   // Relay 2: Quạt hút thông gió (Green)
#define PIN_HEATER          27   // Relay 3: Đèn sưởi / Máy sưởi (Red)
#define PIN_ALARM           33   // Relay 4: Còi / Đèn chớp báo động (Orange)

// Nút Reset WiFi: giữ GPIO 0 (nút BOOT trên dev-board) > 3 giây khi khởi động
#define PIN_RESET_BTN       0    // BOOT button = GPIO 0 (active LOW)
#define RESET_HOLD_MS       3000 // Giữ 3 giây để xóa Wi-Fi & cấu hình cũ

#define RELAY_ACTIVE        HIGH
#define RELAY_INACTIVE      LOW

// --- 2. GIÁ TRỊ MẶC ĐỊNH (Wokwi / Fallback khi NVS trống) ---
// WiFiManager sẽ OVERRIDE các giá trị này khi user cấu hình qua Captive Portal.
// Wokwi Simulator: WiFiManager không hoạt động → vẫn dùng Wokwi-GUEST tự động.
#define DEFAULT_MQTT_HOST   "broker.emqx.io"
#define DEFAULT_MQTT_PORT   1883
#define DEFAULT_MQTT_USER   ""
#define DEFAULT_MQTT_PASS   ""
#define DEFAULT_DEVICE_ID   "SWC-DEMO-NODE-001"
#define PORTAL_TIMEOUT_SEC  180   // 3 phút — sau đó restart nếu không có ai cấu hình

// --- 3. BIẾN RUNTIME (ĐỌC TỪ NVS + WIFIMANAGER) ---
char wm_mqtt_host[64]  = DEFAULT_MQTT_HOST;
char wm_mqtt_user[32]  = DEFAULT_MQTT_USER;
char wm_mqtt_pass[32]  = DEFAULT_MQTT_PASS;
char wm_device_id[32]  = DEFAULT_DEVICE_ID;
int  wm_mqtt_port      = DEFAULT_MQTT_PORT;

// Alias tiện dụng (các hàm phía dưới dùng con trỏ này)
const char* MQTT_BROKER   = wm_mqtt_host;
const char* MQTT_USER     = wm_mqtt_user;
const char* MQTT_PASSWORD = wm_mqtt_pass;
const char* DEVICE_ID     = wm_device_id;

// --- 4. CÂY TOPIC MQTT (Canonical Contract V1 — build tại runtime) ---
// Topic được build sau khi biết DEVICE_ID từ NVS / WiFiManager portal
char TOPIC_TELEMETRY[72];
char TOPIC_HEARTBEAT[72];
char TOPIC_COMMAND[72];
char TOPIC_ACK[72];
char TOPIC_STATUS[72];

// --- 5. CẤU TRÚC DỮ LIỆU CẢM BIẾN ---
struct SensorData {
  float temperature; // °C
  float humidity;    // % RH
  float co2_ppm;     // ppm
  float light_lux;   // Lux
  int   soundRaw;    // ADC Raw
  bool  soundHealthy;
  bool  isValid;
};

// --- 6. MOCK SENSOR ABSTRACTION LAYER (OOP INTERFACE) ---
class ISensorModule {
public:
  virtual bool init() = 0;
  virtual bool read(SensorData& data) = 0;
};

// Lớp 1: Cảm biến vật lý (Hardware Sensors)
class PhysicalSensorModule : public ISensorModule {
private:
  DHT dht;
public:
  PhysicalSensorModule() : dht(DHTPIN, DHTTYPE) {}
  bool init() override {
    dht.begin();
    return true;
  }
  bool read(SensorData& data) override {
    float t = dht.readTemperature();
    float h = dht.readHumidity();
    int sound = analogRead(SOUND_ADC_PIN);

    if (isnan(t) || isnan(h) || t < 5.0 || t > 60.0 || h < 10.0 || h > 100.0) {
      data.isValid = false;
      return false;
    }
    data.temperature  = t;
    data.humidity     = h;
    data.co2_ppm      = 450.0; // Dự phòng (node này không có cảm biến CO2)
    data.light_lux    = 0.10;
    data.soundRaw     = sound;
    data.soundHealthy = (sound > 800);
    data.isValid      = true;
    return true;
  }
};

// Lớp 2: Cảm biến giả lập sinh học (Mock Sensor Module)
class MockSensorModule : public ISensorModule {
private:
  float currentTemp;
  float currentHum;
  float currentCO2;
  float currentLux;
  int   stepCounter;

public:
  MockSensorModule() : currentTemp(29.0), currentHum(78.5), currentCO2(520.0), currentLux(0.12), stepCounter(0) {}

  bool init() override {
    randomSeed(esp_random()); // Dùng hardware RNG của ESP32, tránh đụng chân GPIO 0 (ADC2 / nút BOOT)
    return true;
  }

  bool read(SensorData& data) override {
    stepCounter++;
    // Giả lập biến thiên sinh học tự nhiên (Random Walk + Sinusoidal Drift)
    currentTemp += (random(-5, 6) / 10.0) + (sin(stepCounter * 0.1) * 0.2);
    currentHum  += (random(-8, 9) / 10.0) - (sin(stepCounter * 0.1) * 0.3);
    currentCO2  += (random(-15, 20));
    currentLux   = 0.08 + (random(0, 10) / 100.0);

    // Giữ trong giới hạn vật lý nhà yến
    if (currentTemp < 25.0) currentTemp = 25.5;
    if (currentTemp > 33.0) currentTemp = 32.5;
    if (currentHum  < 65.0) currentHum  = 68.0;
    if (currentHum  > 92.0) currentHum  = 90.0;
    if (currentCO2  < 400.0) currentCO2 = 420.0;
    if (currentCO2  > 900.0) currentCO2 = 880.0;

    data.temperature  = currentTemp;
    data.humidity     = currentHum;
    data.co2_ppm      = currentCO2;
    data.light_lux    = currentLux;
    data.soundRaw     = random(1200, 2400);
    data.soundHealthy = true;
    data.isValid      = true;
    return true;
  }
};

// Khởi tạo đối tượng cảm biến thông qua Interface
#if USE_MOCK_SENSORS
  MockSensorModule sensorDriver;
#else
  PhysicalSensorModule sensorDriver;
#endif

// --- 7. TOÀN CỤC: THAM SỐ ĐIỀU KHIỂN & HÀNG ĐỢI FREERTOS ---
Preferences prefs;
WiFiClient espClient;
PubSubClient mqttClient(espClient);

struct ControlConfig {
  float targetTemp;     // 29.0 °C
  float tempDeadband;   // 1.5 °C (Bật quạt khi > 30.5°C)
  float targetHum;      // 80.0 %
  float humDeadband;    // 3.0 %  (Bật phun sương khi < 77.0%)
  float co2Threshold;   // 700.0 ppm
  bool  isAutoMode;     // true: AUTO, false: MANUAL
} sysConfig;

SensorData latestSensorState;
QueueHandle_t sensorQueue;

// --- 8. ĐỌC / GHI CẤU HÌNH WIFIMANAGER VÀO NVS & BUILD TOPICS ---
void buildTopics() {
  snprintf(TOPIC_TELEMETRY, sizeof(TOPIC_TELEMETRY), "swiftlet/telemetry/%s", DEVICE_ID);
  snprintf(TOPIC_HEARTBEAT, sizeof(TOPIC_HEARTBEAT), "swiftlet/heartbeat/%s", DEVICE_ID);
  snprintf(TOPIC_COMMAND,   sizeof(TOPIC_COMMAND),   "swiftlet/command/%s",   DEVICE_ID);
  snprintf(TOPIC_ACK,       sizeof(TOPIC_ACK),       "swiftlet/ack/%s",       DEVICE_ID);
  snprintf(TOPIC_STATUS,    sizeof(TOPIC_STATUS),    "swiftlet/status/%s",    DEVICE_ID);
}

void loadWiFiManagerConfig() {
  prefs.begin("swc_wifi", true); // read-only
  // getString trả về số ký tự đọc được; nếu key chưa tồn tại → giữ nguyên giá trị default
  prefs.getString("mqtt_host", wm_mqtt_host, sizeof(wm_mqtt_host));
  prefs.getString("mqtt_user", wm_mqtt_user, sizeof(wm_mqtt_user));
  prefs.getString("mqtt_pass", wm_mqtt_pass, sizeof(wm_mqtt_pass));
  prefs.getString("device_id", wm_device_id, sizeof(wm_device_id));
  wm_mqtt_port = prefs.getInt("mqtt_port", DEFAULT_MQTT_PORT);
  prefs.end();

  Serial.println("[NVS] WiFi/MQTT config loaded:");
  Serial.print("  MQTT Host:  "); Serial.println(wm_mqtt_host);
  Serial.print("  MQTT Port:  "); Serial.println(wm_mqtt_port);
  Serial.print("  Device ID:  "); Serial.println(wm_device_id);
}

void saveWiFiManagerConfig(const char* host, const char* user,
                           const char* pass, const char* devid, int port) {
  strlcpy(wm_mqtt_host, host,  sizeof(wm_mqtt_host));
  strlcpy(wm_mqtt_user, user,  sizeof(wm_mqtt_user));
  strlcpy(wm_mqtt_pass, pass,  sizeof(wm_mqtt_pass));
  strlcpy(wm_device_id, devid, sizeof(wm_device_id));
  wm_mqtt_port = (port > 0) ? port : DEFAULT_MQTT_PORT;

  prefs.begin("swc_wifi", false);
  prefs.putString("mqtt_host", wm_mqtt_host);
  prefs.putString("mqtt_user", wm_mqtt_user);
  prefs.putString("mqtt_pass", wm_mqtt_pass);
  prefs.putString("device_id", wm_device_id);
  prefs.putInt("mqtt_port",    wm_mqtt_port);
  prefs.end();

  Serial.println("[NVS] WiFi/MQTT config saved.");
}

// --- 9. KHỞI ĐỘNG WIFIMANAGER (1 WI-FI / 1 SERVER) ---
void startWiFiManager() {
  // Kiểm tra nút RESET: Giữ BOOT (GPIO 0) khi cắm nguồn > RESET_HOLD_MS
  pinMode(PIN_RESET_BTN, INPUT_PULLUP);
  delay(100);
  if (digitalRead(PIN_RESET_BTN) == LOW) {
    unsigned long held = millis();
    while (digitalRead(PIN_RESET_BTN) == LOW) {
      if (millis() - held > RESET_HOLD_MS) {
        Serial.println("[WiFiManager] RESET button held — clearing WiFi & NVS config!");
        WiFiManager wmTmp;
        wmTmp.resetSettings(); // Xóa SSID/Pass đã lưu trong WiFi stack
        prefs.begin("swc_wifi", false);
        prefs.clear();
        prefs.end();
        Serial.println("[WiFiManager] Done. Restarting...");
        delay(500);
        ESP.restart();
      }
    }
  }

  // Nạp cấu hình MQTT / Device ID đã lưu trong NVS
  loadWiFiManagerConfig();

  WiFiManager wm;
  wm.setTitle("SwiftletCare Node Config");
  wm.setConfigPortalTimeout(PORTAL_TIMEOUT_SEC);

  // ---- Custom Parameters hiển thị trong form Captive Portal ----
  char port_str[6];
  snprintf(port_str, sizeof(port_str), "%d", wm_mqtt_port);

  WiFiManagerParameter p_sep1("<hr><b>MQTT Broker</b>");
  WiFiManagerParameter p_mqtt_host("mqtt_host", "MQTT Broker Host",       wm_mqtt_host, 64);
  WiFiManagerParameter p_mqtt_port("mqtt_port", "MQTT Port (1883/8883)",  port_str,     6);
  WiFiManagerParameter p_mqtt_user("mqtt_user", "MQTT Username (tuy chon)", wm_mqtt_user, 32);
  WiFiManagerParameter p_mqtt_pass("mqtt_pass", "MQTT Password (tuy chon)", wm_mqtt_pass, 32);
  WiFiManagerParameter p_sep2("<hr><b>Device</b>");
  WiFiManagerParameter p_device_id("device_id", "Device ID (SWC-DEMO-NODE-xxx)", wm_device_id, 32);

  wm.addParameter(&p_sep1);
  wm.addParameter(&p_mqtt_host);
  wm.addParameter(&p_mqtt_port);
  wm.addParameter(&p_mqtt_user);
  wm.addParameter(&p_mqtt_pass);
  wm.addParameter(&p_sep2);
  wm.addParameter(&p_device_id);

  // Tên AP Captive Portal (có mật khẩu provisioning tối thiểu 8 ký tự, tránh mở AP trống)
  // NOTE: Port 8883 trên WiFiClient thường KHÔNG phải MQTT TLS; chỉ bật TLS khi dùng WiFiClientSecure + CA cert.
  const char* apPass = "Swiftlet#2026";
  Serial.println("[WiFiManager] Starting autoConnect (AP: SwiftletCare_Config, WPA2 protected)...");
  bool ok = wm.autoConnect("SwiftletCare_Config", apPass);

  if (!ok) {
    // FR-CTRL-05 / NFR-REL-01: KHÔNG gọi ESP.restart() khi portal timeout để tránh restart loop
    // làm gián đoạn local AUTO control khi mất Wi-Fi/Cloud.
    Serial.println("[WiFiManager] Portal timeout — continuing in OFFLINE LOCAL AUTO mode (no restart loop).");
    return;
  }

  int parsedPort = atoi(p_mqtt_port.getValue());
  if (parsedPort == 8883) {
    Serial.println("[SECURITY WARNING] Port 8883 configured on plain WiFiClient: NOT TLS until WiFiClientSecure + CA cert is enabled.");
  }

  // Lưu custom params mà user đã nhập vào NVS
  saveWiFiManagerConfig(
    p_mqtt_host.getValue(),
    p_mqtt_user.getValue(),
    p_mqtt_pass.getValue(),
    p_device_id.getValue(),
    atoi(p_mqtt_port.getValue())
  );

  // Rebuild MQTT topics với Device ID mới
  buildTopics();

  Serial.println("[WiFiManager] WiFi connected!");
  Serial.print("  SSID: "); Serial.println(WiFi.SSID());
  Serial.print("  IP:   "); Serial.println(WiFi.localIP());
}

// --- 10. LOCAL RULE-BASED AUTOMATIC CONTROL ENGINE ---
void evaluateRuleBasedControl(const SensorData& data) {
  if (!sysConfig.isAutoMode) return;

  if (!data.isValid) {
    // Fail-Safe: Ngắt máy bơm và sưởi khi cảm biến lỗi
    digitalWrite(PIN_MISTING, RELAY_INACTIVE);
    digitalWrite(PIN_HEATER, RELAY_INACTIVE);
    return;
  }

  // RULE 1 & 2: Kiểm soát độ ẩm (Máy phun sương)
  if (data.humidity < (sysConfig.targetHum - sysConfig.humDeadband)) {
    digitalWrite(PIN_MISTING, RELAY_ACTIVE);
  } else if (data.humidity >= sysConfig.targetHum) {
    digitalWrite(PIN_MISTING, RELAY_INACTIVE);
  }

  // RULE 3 & 4: Kiểm soát nhiệt độ & CO2 (Quạt hút thông gió)
  bool needCooling     = (data.temperature > (sysConfig.targetTemp + sysConfig.tempDeadband));
  bool needVentilation = (data.co2_ppm > sysConfig.co2Threshold);
  if (needCooling || needVentilation) {
    digitalWrite(PIN_FAN, RELAY_ACTIVE);
  } else if (data.temperature <= sysConfig.targetTemp && data.co2_ppm <= 550.0) {
    digitalWrite(PIN_FAN, RELAY_INACTIVE);
  }

  // RULE 5: Bảo vệ nhiệt độ thấp (Máy sưởi)
  if (data.temperature < 26.0) {
    digitalWrite(PIN_HEATER, RELAY_ACTIVE);
  } else if (data.temperature >= 27.5) {
    digitalWrite(PIN_HEATER, RELAY_INACTIVE);
  }

  // RULE 6: Báo động lọt sáng (Bảo vệ tổ chim)
  if (data.light_lux > 1.0) {
    digitalWrite(PIN_ALARM, RELAY_ACTIVE);
  } else {
    digitalWrite(PIN_ALARM, RELAY_INACTIVE);
  }
}

// --- 11. TASK FREERTOS (CORE 1): SENSING & CONTROL ENGINE ---
void Task_ControlLoop(void *pvParameters) {
  SensorData localData;
  for (;;) {
    if (sensorDriver.read(localData)) {
      latestSensorState = localData;
      evaluateRuleBasedControl(localData);
      xQueueOverwrite(sensorQueue, &localData);
    }
    vTaskDelay(pdMS_TO_TICKS(2000)); // Chu kỳ 2 giây
  }
}

// --- 12. TASK FREERTOS (CORE 0): NETWORK, TELEMETRY, HEARTBEAT & MQTT ---
void sendAck(const char* cmdId, const char* status, const char* message) {
  StaticJsonDocument<256> ack;
  ack["commandId"] = cmdId;
  ack["deviceId"]  = DEVICE_ID;
  ack["status"]    = status;
  ack["mode"]      = sysConfig.isAutoMode ? "AUTO" : "MANUAL";
  if (message != NULL) ack["message"] = message;

  char buf[256];
  serializeJson(ack, buf);
  mqttClient.publish(TOPIC_ACK, buf);
}

void mqttCallback(char* topic, byte* payload, unsigned int length) {
  StaticJsonDocument<512> doc;
  if (deserializeJson(doc, payload, length)) {
    sendAck("00000000-0000-0000-0000-000000000000", "FAILED", "Invalid JSON format");
    return;
  }

  const char* cmdId  = doc["commandId"] | "00000000-0000-0000-0000-000000000000";
  const char* action = doc["action"];

  if (action == NULL) {
    sendAck(cmdId, "FAILED", "Missing command action");
    return;
  }

  if (strcmp(action, "SET_RELAY") == 0) {
    const char* target = doc["target"];
    if (target == NULL || !doc["state"].is<int>()) {
      sendAck(cmdId, "FAILED", "Missing target or integer state");
      return;
    }
    int state = doc["state"].as<int>();
    if (state != 0 && state != 1) {
      sendAck(cmdId, "FAILED", "Invalid relay state; must be 0 or 1");
      return;
    }
    int pinState = (state == 1) ? RELAY_ACTIVE : RELAY_INACTIVE;
    if      (strcmp(target, "misting") == 0) digitalWrite(PIN_MISTING, pinState);
    else if (strcmp(target, "fan")     == 0) digitalWrite(PIN_FAN,     pinState);
    else if (strcmp(target, "heater")  == 0) digitalWrite(PIN_HEATER,  pinState);
    else if (strcmp(target, "alarm")   == 0) digitalWrite(PIN_ALARM,   pinState);
    else { sendAck(cmdId, "FAILED", "Unsupported relay target"); return; }

    sysConfig.isAutoMode = false;
    sendAck(cmdId, "SUCCESS", "Actuator switched; mode changed to MANUAL");
  }
  else if (strcmp(action, "UPDATE_THRESHOLDS") == 0) {
    if ((!doc["targetTemp"].is<float>() && !doc["targetTemp"].is<int>()) ||
        (!doc["targetHum"].is<float>()  && !doc["targetHum"].is<int>())  ||
        (!doc["isAutoMode"].is<bool>())) {
      sendAck(cmdId, "FAILED", "Missing or invalid threshold fields");
      return;
    }
    float newTemp = doc["targetTemp"].as<float>();
    float newHum  = doc["targetHum"].as<float>();
    bool  newMode = doc["isAutoMode"].as<bool>();
    if (newTemp < -20.0f || newTemp > 60.0f || newHum < 0.0f || newHum > 100.0f) {
      sendAck(cmdId, "FAILED", "Threshold values out of valid range");
      return;
    }
    sysConfig.targetTemp = newTemp;
    sysConfig.targetHum  = newHum;
    sysConfig.isAutoMode = newMode;

    prefs.begin("swc_cfg", false);
    prefs.putFloat("temp", sysConfig.targetTemp);
    prefs.putFloat("hum",  sysConfig.targetHum);
    prefs.putBool("auto",  sysConfig.isAutoMode);
    prefs.end();
    sendAck(cmdId, "SUCCESS", "Thresholds updated in NVS; mode updated");
  }
  else if (strcmp(action, "PROVISION_DEVICE") == 0) {
    const char* farmId = doc["farmId"];
    const char* zoneId = doc["zoneId"];
    const char* serial = doc["serialNumber"] | "NM-ESP32-001";
    if (farmId == NULL || zoneId == NULL) {
      sendAck(cmdId, "FAILED", "Missing farmId or zoneId in PROVISION_DEVICE command");
      return;
    }
    prefs.begin("swc_cfg", false);
    prefs.putString("farm",   farmId);
    prefs.putString("zone",   zoneId);
    prefs.putString("serial", serial);
    prefs.putBool("prov", true);
    prefs.end();
    Serial.print("[PROVISION] Farm: "); Serial.print(farmId);
    Serial.print(", Zone: ");           Serial.println(zoneId);
    sendAck(cmdId, "SUCCESS", "Device provisioned in NVS; activation ready");
  }
  else {
    sendAck(cmdId, "FAILED", "Unsupported command action");
  }
}

void Task_NetworkManager(void *pvParameters) {
  // WiFi đã được kết nối bởi startWiFiManager() trong setup().
  // Task này chỉ duy trì MQTT và gửi telemetry / heartbeat.
  mqttClient.setServer(wm_mqtt_host, wm_mqtt_port);
  mqttClient.setBufferSize(768);
  mqttClient.setCallback(mqttCallback);

  SensorData sData;
  TickType_t lastTelemetryTick = 0;
  TickType_t lastHeartbeatTick = 0;

  for (;;) {
    // 1. Quản lý kết nối WiFi & MQTT (Auto-Reconnect)
    if (WiFi.status() != WL_CONNECTED) {
      Serial.println("[WiFi] Lost connection, reconnecting...");
      WiFi.reconnect();
      vTaskDelay(pdMS_TO_TICKS(5000));
      continue;
    }

    if (!mqttClient.connected()) {
      char offline_payload[] = "{\"status\":\"offline\"}";
      bool ok = (strlen(MQTT_USER) > 0)
        ? mqttClient.connect(DEVICE_ID, MQTT_USER, MQTT_PASSWORD,
                             TOPIC_STATUS, 1, true, offline_payload)
        : mqttClient.connect(DEVICE_ID,
                             TOPIC_STATUS, 1, true, offline_payload);

      if (ok) {
        mqttClient.publish(TOPIC_STATUS, "{\"status\":\"online\"}", true);
        mqttClient.subscribe(TOPIC_COMMAND, 1);
        Serial.print("[MQTT] Connected → ");
        Serial.print(wm_mqtt_host); Serial.print(":"); Serial.println(wm_mqtt_port);
      } else {
        vTaskDelay(pdMS_TO_TICKS(3000));
        continue;
      }
    }

    mqttClient.loop();

    TickType_t now = xTaskGetTickCount();

    // 2. Gửi Telemetry mỗi 5 giây
    if (now - lastTelemetryTick >= pdMS_TO_TICKS(5000)) {
      lastTelemetryTick = now;
      if (xQueuePeek(sensorQueue, &sData, 0) == pdTRUE) {
        StaticJsonDocument<1024> doc;
        doc["deviceId"] = DEVICE_ID;

        JsonObject metrics = doc.createNestedObject("metrics");
        metrics["temperature"] = serialized(String(sData.temperature, 2));
        metrics["humidity"]    = serialized(String(sData.humidity, 2));
#if USE_MOCK_SENSORS
        metrics["lux"]         = serialized(String(sData.light_lux, 2));
        metrics["co2"]         = round(sData.co2_ppm);
        metrics["audioRms"]    = serialized(String((float)sData.soundRaw / 4095.0, 2));
        metrics["audioHealthy"] = sData.soundHealthy;
#else
        // INT01-R1: Node này chỉ có DHT22. Không có cảm biến CO2/ánh sáng/mic vật lý.
        metrics["lux"]          = nullptr;
        metrics["co2"]          = nullptr;
        metrics["audioRms"]     = nullptr;
        metrics["audioHealthy"] = nullptr;
#endif

        JsonObject relays = doc.createNestedObject("actuators");
        relays["misting"] = (digitalRead(PIN_MISTING) == RELAY_ACTIVE);
        relays["fan"]     = (digitalRead(PIN_FAN)     == RELAY_ACTIVE);
        relays["heater"]  = (digitalRead(PIN_HEATER)  == RELAY_ACTIVE);
        relays["alarm"]   = (digitalRead(PIN_ALARM)   == RELAY_ACTIVE);

        JsonObject state = doc.createNestedObject("state");
        state["mode"]        = sysConfig.isAutoMode ? "AUTO" : "MANUAL";
        state["networkRssi"] = WiFi.RSSI();
        state["freeHeap"]    = ESP.getFreeHeap();

        JsonObject prov        = doc.createNestedObject("provenance");
        JsonObject provSensors = prov.createNestedObject("sensors");
#if USE_MOCK_SENSORS
        prov["source"]              = "MIXED";
        provSensors["temperature"]  = "SIMULATED";
        provSensors["humidity"]     = "SIMULATED";
        provSensors["co2"]          = "SIMULATED";
        provSensors["lux"]          = "SIMULATED";
        provSensors["audio"]        = "SIMULATED";
#else
        prov["source"]              = "PHYSICAL";
        provSensors["temperature"]  = "PHYSICAL";
        provSensors["humidity"]     = "PHYSICAL";
        provSensors["co2"]          = "UNAVAILABLE";
        provSensors["lux"]          = "UNAVAILABLE";
        provSensors["audio"]        = "UNAVAILABLE";
#endif
        provSensors["networkRssi"]  = "PHYSICAL";

        char buf[768];
        serializeJson(doc, buf);
        mqttClient.publish(TOPIC_TELEMETRY, buf);
        Serial.print("[TELEMETRY] "); Serial.println(buf);
      }
    }

    // 3. Gửi Heartbeat mỗi 30 giây
    if (now - lastHeartbeatTick >= pdMS_TO_TICKS(30000)) {
      lastHeartbeatTick = now;
      StaticJsonDocument<256> hb;
      hb["deviceId"] = DEVICE_ID;
      hb["uptime"]   = millis() / 1000;
      hb["ip"]       = WiFi.localIP().toString();
      hb["ssid"]     = WiFi.SSID();
      hb["freeHeap"] = ESP.getFreeHeap();
      hb["mockMode"] = (USE_MOCK_SENSORS == 1);

      char hbBuf[256];
      serializeJson(hb, hbBuf);
      mqttClient.publish(TOPIC_HEARTBEAT, hbBuf);
      Serial.print("[HEARTBEAT] "); Serial.println(hbBuf);
    }

    vTaskDelay(pdMS_TO_TICKS(50));
  }
}

// --- 13. SETUP HỆ THỐNG ---
void setup() {
  Serial.begin(115200);
  Serial.println("\n=======================================================");
  Serial.println("  SWIFTLETCARE - ENTERPRISE FIRMWARE (ESP32)           ");
  Serial.println("  + WiFiManager Captive Portal (tzapu/WiFiManager)     ");
  Serial.println("=======================================================");

  // Khởi tạo GPIO Actuators (trạng thái an toàn ban đầu: TẮT HẾT)
  pinMode(PIN_MISTING, OUTPUT); digitalWrite(PIN_MISTING, RELAY_INACTIVE);
  pinMode(PIN_FAN,     OUTPUT); digitalWrite(PIN_FAN,     RELAY_INACTIVE);
  pinMode(PIN_HEATER,  OUTPUT); digitalWrite(PIN_HEATER,  RELAY_INACTIVE);
  pinMode(PIN_ALARM,   OUTPUT); digitalWrite(PIN_ALARM,   RELAY_INACTIVE);

  // Khởi tạo Sensor Driver
  sensorDriver.init();
#if USE_MOCK_SENSORS
  Serial.println("[MODE] >>> MOCK SENSOR ABSTRACTION LAYER ACTIVATED <<<");
#else
  Serial.println("[MODE] >>> PHYSICAL SENSOR DRIVER ACTIVATED <<<");
#endif

  // Đọc cấu hình vi khí hậu từ NVS
  prefs.begin("swc_cfg", true);
  sysConfig.targetTemp   = prefs.getFloat("temp", 29.0);
  sysConfig.tempDeadband = 1.5;
  sysConfig.targetHum    = prefs.getFloat("hum",  80.0);
  sysConfig.humDeadband  = 3.0;
  sysConfig.co2Threshold = 700.0;
  sysConfig.isAutoMode   = prefs.getBool("auto",  true);
  prefs.end();

  // *** BƯỚC QUAN TRỌNG: Khởi động WiFiManager ***
  // Lần đầu  → mở AP "SwiftletCare_Config", user cấu hình qua trình duyệt
  // Lần sau  → tự kết nối mạng đã lưu, không hiện portal
  // Giữ BOOT → xóa toàn bộ config và vào lại portal
  startWiFiManager();

  // Tạo Queue giao tiếp giữa 2 Core
  sensorQueue = xQueueCreate(1, sizeof(SensorData));

  // Gán FreeRTOS Task vào từng Core
  xTaskCreatePinnedToCore(Task_ControlLoop,   "Task_Control", 4096, NULL, 3, NULL, 1); // Core 1
  xTaskCreatePinnedToCore(Task_NetworkManager,"Task_Network", 8192, NULL, 2, NULL, 0); // Core 0
  // Stack 8192 cho Task_Network vì WiFiManager + PubSubClient dùng khá nhiều stack
}

void loop() {
  vTaskDelete(NULL); // FreeRTOS quản lý toàn bộ CPU
}
