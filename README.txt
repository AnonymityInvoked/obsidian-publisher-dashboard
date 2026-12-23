Obsidian Publisher Dashboard
With a current Node.js LTS installed, run node server.cjs from this directory. Open http://127.0.0.1:8769/. No API keys are needed to open the dashboard, inspect the release checklist, or try a clearly labeled manual snapshot. Live Nexus and CurseForge counts require their respective API keys.
The service listens only on loopback. No scraping and no automatic third-party submissions.
GameBanana is linked to Obsidian 759835. Nexus Mods is linked to Super WorldBox 66.
Paste your personal Nexus key and approved CurseForge metadata key in Connections. Credentials are kept only in running memory and never saved to dashboard-data.json. For CurseForge, enter the numerical project ID from your creator project.
Refresh all is user-initiated. CurseForge API statistics are live only; manual entries are persisted. Current downloads are not deduplicated across platforms. Data/history belongs to this local workspace.
To stop the review instance, press Ctrl+C in the terminal running node server.cjs.
