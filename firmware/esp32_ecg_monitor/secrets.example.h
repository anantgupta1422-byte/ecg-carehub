// Copy this file to secrets.h and fill in your values. secrets.h is git-ignored.
#pragma once

#define WIFI_SSID      "your-wifi-name"
#define WIFI_PASSWORD  "your-wifi-password"

// Full ingest URL of your deployed app, e.g. https://your-app.emergent.host/api/device/ingest
#define INGEST_URL     "https://your-app-url/api/device/ingest"

// Must match ECG_DEVICE_KEY in backend/.env (shown in the app: My monitor -> Connect ESP32 device -> Device setup)
#define DEVICE_KEY     "paste-device-key-here"

// Patient this wearable belongs to (shown in the same Device setup panel)
#define PATIENT_ID     "paste-patient-id-here"

#define DEVICE_ID      "esp32-01"
