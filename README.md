# South Bay Trail Snow Watch

A lightweight static web app that tracks **7-day and 14-day snow forecasts** for hiking trails and peaks across the South Bay of California (Santa Cruz Mountains & Diablo Range), including Black Mountain, Mount Umunhum, Loma Prieta, Mount Hamilton, Castle Rock, and Mission Peak.

## Features
- **Live 7-Day & 14-Day Snow Verdict**: Instantly see whether snow is forecast on any South Bay trail, along with the lowest snow line (freezing level) and coldest summit temperature.
- **Elevation-Adjusted Forecasts**: Queries [Open-Meteo](https://open-meteo.com/) downscaled to each peak's summit elevation—no API key required.
- **Snow Watch Detection**: Flags peaks when the freezing level drops within 600 ft (185 m) of the summit during precipitation.
- **Interactive Topographic Map**: Click any trail marker for detailed forecasts, search any California peak/trail, or click anywhere on the map to inspect a custom spot.
- **Freezing Level vs. Summit Chart**: Visualizes how close the daily minimum freezing level gets to each trail's summit elevation.

## Running Locally
Serve the folder with any static file server, for example:
```bash
python -m http.server 8765
```
Then open `http://localhost:8765`.
