# n8n Observer

A TypeScript-based observer that monitors n8n executions via API and collects statistics data with monthly rotation.

## Features

- **Real-time Monitoring**: Polls n8n API every 15 seconds
- **Statistics Collection**: Tracks execution counts, success/failure rates, and workflow metrics
- **Monthly Rotation**: Automatically archives data when month changes (e.g., `statistics-2025-09.json`)
- **Persistent Storage**: Maintains data across restarts
- **Error Handling**: Robust error handling with graceful degradation

## Prerequisites

- Node.js >= 18.0.0
- npm or pnpm
- n8n API Key

## Installation

```bash
# Install dependencies
npm install

# Or using pnpm
pnpm install
```

## Configuration

### API Key Setup

1. **Get your n8n API Key:**
   - Go to your n8n instance: Settings > API Keys
   - Create a new API key or copy an existing one

2. **Set up environment variables:**
   ```bash
   # Copy the example file
   cp env.example .env
   
   # Edit .env and add your API key
   N8N_API_KEY=your_actual_api_key_here
   ```

   Or set the environment variable directly:
   ```bash
   # Windows
   set N8N_API_KEY=your_actual_api_key_here
   
   # Linux/macOS
   export N8N_API_KEY=your_actual_api_key_here
   ```

## Usage

⚠️ **Important**: The application will exit immediately if no API key is provided.

### Development Mode (with auto-reload)
```bash
npm run dev
```

### Production Mode
```bash
npm start
```

### Build TypeScript
```bash
npm run build
```

### Configuration Options

The observer is configured to:
- **API URL**: `https://nmsaiagents.app.n8n.cloud/api/v1/executions?limit=100`
- **Poll Interval**: 15 seconds
- **Data Directory**: `./data/`
- **Current Statistics**: `./data/statistics.json`
- **Archived Statistics**: `./data/statistics-YYYY-MM.json`

You can customize these settings by setting environment variables:
```bash
# Custom API URL
N8N_API_URL=https://your-n8n-instance.com/api/v1/executions?limit=100

# Custom poll interval (milliseconds)
POLL_INTERVAL=15000
```

## Data Structure

The statistics JSON contains:

```json
{
  "totalExecutions": 150,
  "successfulExecutions": 120,
  "failedExecutions": 25,
  "runningExecutions": 5,
  "canceledExecutions": 0,
  "crashedExecutions": 0,
  "workflows": {
    "workflow-id-1": {
      "name": "Workflow Name",
      "executions": 50,
      "successful": 45,
      "failed": 5,
      "lastKnownFailure": "2025-01-15T09:30:00.000Z",
      "lastKnownExecution": "2025-01-15T10:30:00.000Z",
      "lastFailureReason": "Connection timeout after 30 seconds"
    }
  },
  "lastUpdated": "2025-01-15T10:30:00.000Z",
  "dataPoints": [
    {
      "timestamp": "2025-01-15T10:30:00.000Z",
      "total": 150,
      "successful": 120,
      "failed": 25,
      "running": 5,
      "canceled": 0,
      "crashed": 0
    }
    // ... last 5 data points only
  ]
}
```

## Monthly Rotation

When a new month begins, the system automatically:
1. Saves the previous month's data to `statistics-YYYY-MM.json`
2. Resets the current statistics
3. Continues collecting data for the new month

## Graceful Shutdown

The observer handles SIGINT and SIGTERM signals for graceful shutdown:
- Press `Ctrl+C` to stop the observer
- The observer will complete any ongoing operations before exiting

## Error Handling

- API failures are logged but don't stop the observer
- File system errors are handled gracefully
- The observer continues running even if individual requests fail
- Network timeouts are handled automatically by axios

## File Structure

```
├── observer.ts          # Main observer implementation
├── package.json         # Dependencies and scripts
├── tsconfig.json        # TypeScript configuration
├── .npmrc              # pnpm configuration
├── data/               # Data directory (created automatically)
│   ├── statistics.json # Current month statistics
│   └── statistics-2025-09.json # Previous month archive
└── README.md           # This file
```
