/*
 * ECG Care Hub — ESP32 + AD8232 wearable firmware
 * IoT-Based Real-Time ECG Telemedicine Monitor with Gen-AI Contextual Chatbot
 * Punjab Engineering College, Chandigarh — Minor Project
 *
 * Pipeline (per 15-second session):
 *   AD8232 analog out -> ESP32 12-bit ADC @ 250 Hz -> DSP (DC removal, 0.5 Hz high-pass,
 *   50 Hz notch, 40 Hz low-pass) -> R-peak detection -> BPM avg/min/max + signal quality
 *   -> downsample to 125 Hz -> JSON -> HTTPS POST /api/device/ingest (X-Device-Key)
 *
 * Wiring (AD8232 -> ESP32 DevKit V1):
 *   3.3V   -> 3V3        GND -> GND
 *   OUTPUT -> GPIO34 (ADC1_CH6, input-only)
 *   LO+    -> GPIO32     LO- -> GPIO33     (lead-off detection)
 *   SDN    -> 3V3 (or leave unconnected)
 *   Electrodes: RA (red) right arm/chest, LA (yellow) left arm/chest, RL (green) right leg / lower abdomen
 *
 * Libraries: ArduinoJson (v7) — Arduino Library Manager. Board: "ESP32 Dev Module".
 * Setup: copy secrets.example.h -> secrets.h and fill in Wi-Fi + values from the app's Device setup panel.
 *
 * Safety: battery-powered only while electrodes are on the body (never USB-to-mains while attached).
 * Educational prototype — not a medical device.
 */

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include "secrets.h"

// ---------------- configuration ----------------
static const int PIN_ECG = 34;
static const int PIN_LO_PLUS = 32;
static const int PIN_LO_MINUS = 33;
static const int PIN_LED = 2;

static const int SAMPLE_HZ = 250;
static const int SESSION_SECONDS = 15;
static const int N_SAMPLES = SAMPLE_HZ * SESSION_SECONDS;  // 3750
static const int STORE_DIVIDER = 2;                        // 250 Hz -> 125 Hz upload
static const float AD8232_GAIN = 1100.0f;                  // instrumentation gain of the AD8232 module
static const float ADC_VREF = 3.3f;
static const unsigned long PAUSE_BETWEEN_SESSIONS_MS = 60UL * 1000UL;

static float samples[N_SAMPLES];  // filtered, input-referred millivolts
static int leadOffCount = 0;

// ---------------- simple biquad IIR filter ----------------
struct Biquad {
  float b0, b1, b2, a1, a2, z1 = 0, z2 = 0;
  float process(float x) {
    float y = b0 * x + z1;
    z1 = b1 * x - a1 * y + z2;
    z2 = b2 * x - a2 * y;
    return y;
  }
  void reset() { z1 = z2 = 0; }
};

// RBJ cookbook designs (fs = 250 Hz)
Biquad makeHighpass(float fc, float q) {
  float w = 2 * PI * fc / SAMPLE_HZ, a = sin(w) / (2 * q), c = cos(w), a0 = 1 + a;
  return {(1 + c) / 2 / a0, -(1 + c) / a0, (1 + c) / 2 / a0, -2 * c / a0, (1 - a) / a0};
}
Biquad makeLowpass(float fc, float q) {
  float w = 2 * PI * fc / SAMPLE_HZ, a = sin(w) / (2 * q), c = cos(w), a0 = 1 + a;
  return {(1 - c) / 2 / a0, (1 - c) / a0, (1 - c) / 2 / a0, -2 * c / a0, (1 - a) / a0};
}
Biquad makeNotch(float fc, float q) {
  float w = 2 * PI * fc / SAMPLE_HZ, a = sin(w) / (2 * q), c = cos(w), a0 = 1 + a;
  return {1 / a0, -2 * c / a0, 1 / a0, -2 * c / a0, (1 - a) / a0};
}

Biquad hp = makeHighpass(0.5f, 0.707f);   // baseline wander
Biquad notch = makeNotch(50.0f, 30.0f);   // Indian mains 50 Hz
Biquad lp = makeLowpass(40.0f, 0.707f);   // muscle / HF noise

// ---------------- Wi-Fi ----------------
void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;
  Serial.printf("Connecting to %s", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  unsigned long t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < 20000) {
    delay(400);
    Serial.print(".");
  }
  Serial.println(WiFi.status() == WL_CONNECTED ? " connected" : " FAILED");
}

// ---------------- acquisition ----------------
void acquireSession() {
  hp.reset(); notch.reset(); lp.reset();
  leadOffCount = 0;
  const unsigned long periodUs = 1000000UL / SAMPLE_HZ;
  unsigned long next = micros();
  // warm-up 1 s so filters settle (discarded)
  for (int i = 0; i < SAMPLE_HZ; i++) {
    while ((long)(micros() - next) < 0) {}
    next += periodUs;
    float v = analogRead(PIN_ECG) * ADC_VREF / 4095.0f;
    lp.process(notch.process(hp.process(v)));
  }
  for (int i = 0; i < N_SAMPLES; i++) {
    while ((long)(micros() - next) < 0) {}
    next += periodUs;
    bool leadOff = digitalRead(PIN_LO_PLUS) || digitalRead(PIN_LO_MINUS);
    if (leadOff) leadOffCount++;
    float volts = analogRead(PIN_ECG) * ADC_VREF / 4095.0f;
    float filtered = lp.process(notch.process(hp.process(volts)));
    samples[i] = leadOff ? 0.0f : filtered / AD8232_GAIN * 1000.0f;  // input-referred mV
  }
}

// ---------------- analysis ----------------
struct Stats { float avg, mn, mx; int beats; const char* quality; };

Stats analyse() {
  // Normalise polarity: R peaks should be positive
  float mx = -1e9, mn = 1e9;
  for (int i = 0; i < N_SAMPLES; i++) { mx = max(mx, samples[i]); mn = min(mn, samples[i]); }
  if (fabs(mn) > fabs(mx)) {
    for (int i = 0; i < N_SAMPLES; i++) samples[i] = -samples[i];
    float t = mx; mx = -mn; mn = -t;
  }
  // Adaptive threshold R-peak detection, 250 ms refractory
  float thr = 0.55f * mx;
  int refractory = SAMPLE_HZ / 4;
  int peaks[64]; int np = 0; int last = -refractory;
  for (int i = 1; i < N_SAMPLES - 1 && np < 64; i++) {
    if (samples[i] > thr && samples[i] >= samples[i - 1] && samples[i] >= samples[i + 1] && i - last > refractory) {
      peaks[np++] = i; last = i;
    }
  }
  Stats s = {0, 0, 0, np, "good"};
  if (np >= 2) {
    float sum = 0, lo = 1e9, hi = 0;
    for (int k = 1; k < np; k++) {
      float bpm = 60.0f * SAMPLE_HZ / (peaks[k] - peaks[k - 1]);
      sum += bpm; lo = min(lo, bpm); hi = max(hi, bpm);
    }
    s.avg = sum / (np - 1); s.mn = lo; s.mx = hi;
  }
  // Quality: lead-off time, implausible rate, or high sample-to-sample noise
  float noise = 0;
  for (int i = 1; i < N_SAMPLES; i++) noise += fabs(samples[i] - samples[i - 1]);
  noise /= N_SAMPLES;
  float leadOffPct = 100.0f * leadOffCount / N_SAMPLES;
  if (leadOffPct > 5 || np < 5 || s.avg < 30 || s.avg > 220 || noise > 0.08f * max(mx, 0.01f)) s.quality = "artifact_noise";
  else if (noise < 0.02f * mx) s.quality = "excellent";
  return s;
}

// ---------------- upload ----------------
bool upload(const Stats& s, const String& msgId) {
  connectWiFi();
  if (WiFi.status() != WL_CONNECTED) return false;

  JsonDocument doc;
  doc["device_id"] = DEVICE_ID;
  doc["patient_id"] = PATIENT_ID;
  doc["msg_id"] = msgId;  // same id on every retry -> server stores the session once
  doc["duration_seconds"] = SESSION_SECONDS;
  doc["avg_bpm"] = roundf(s.avg * 10) / 10;
  doc["min_bpm"] = roundf(s.mn * 10) / 10;
  doc["max_bpm"] = roundf(s.mx * 10) / 10;
  doc["quality"] = s.quality;
  JsonArray wave = doc["waveform"].to<JsonArray>();
  for (int i = 0; i < N_SAMPLES; i += STORE_DIVIDER) wave.add(roundf(samples[i] * 10000) / 10000);

  String body;
  serializeJson(doc, body);

  WiFiClientSecure client;
  client.setInsecure();  // prototype: skip CA validation (pin the server cert for production)
  HTTPClient http;
  http.begin(client, INGEST_URL);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Key", DEVICE_KEY);
  http.setTimeout(15000);
  int code = http.POST(body);
  Serial.printf("POST %d (%u bytes): %s\n", code, body.length(), http.getString().c_str());
  http.end();
  return code == 201;
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_LO_PLUS, INPUT);
  pinMode(PIN_LO_MINUS, INPUT);
  pinMode(PIN_LED, OUTPUT);
  analogReadResolution(12);
  analogSetPinAttenuation(PIN_ECG, ADC_11db);  // full 0-3.3 V range
  connectWiFi();
}

void loop() {
  Serial.println("Recording 15 s ECG session — stay still...");
  digitalWrite(PIN_LED, HIGH);
  acquireSession();
  digitalWrite(PIN_LED, LOW);

  Stats s = analyse();
  Serial.printf("beats=%d avg=%.1f min=%.1f max=%.1f quality=%s\n", s.beats, s.avg, s.mn, s.mx, s.quality);

  if (s.avg < 20 || s.avg > 250) {
    Serial.println("No usable heartbeat (check electrodes) — not uploading.");
  } else {
    String msgId = String(DEVICE_ID) + "-" + String((uint32_t)ESP.getEfuseMac(), HEX) + "-" + String(millis());
    for (int attempt = 1; attempt <= 3 && !upload(s, msgId); attempt++) delay(2000 * attempt);
  }
  delay(PAUSE_BETWEEN_SESSIONS_MS);
}
