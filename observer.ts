import axios, { AxiosResponse } from 'axios';
import * as fs from 'fs-extra';
import * as path from 'path';
import * as dotenv from 'dotenv';

// Load environment variables
dotenv.config();

// Check if API key is provided
if (!process.env.N8N_API_KEY) {
  console.error('❌ ERROR: N8N_API_KEY environment variable is required!');
  console.error('');
  console.error('Please set your n8n API key using one of these methods:');
  console.error('');
  console.error('1. Environment variable:');
  console.error('   Windows: $env:N8N_API_KEY="your_api_key_here"');
  console.error('   Linux/macOS: export N8N_API_KEY="your_api_key_here"');
  console.error('');
  console.error('2. Create a .env file:');
  console.error('   cp env.example .env');
  console.error('   # Then edit .env and add: N8N_API_KEY=your_api_key_here');
  console.error('');
  console.error('Get your API key from: Settings > API Keys in your n8n instance');
  process.exit(1);
}

interface Execution {
  id: string;
  finished: boolean;
  mode: string;
  startedAt: string;
  stoppedAt?: string;
  workflowId: string;
  workflowData?: {
    id: string;
    name: string;
  };
  status: 'running' | 'success' | 'error' | 'crashed' | 'canceled';
  data?: any;
  error?: {
    message: string;
    stack?: string;
    [key: string]: any;
  };
}

interface ExecutionsResponse {
  data: Execution[];
  count: number;
}

interface Statistics {
  totalExecutions: number;
  successfulExecutions: number;
  failedExecutions: number;
  runningExecutions: number;
  canceledExecutions: number;
  crashedExecutions: number;
  workflows: {
    [workflowId: string]: {
      name: string;
      executions: number;
      successful: number;
      failed: number;
      lastKnownFailure?: string;
      lastKnownExecution?: string;
      lastFailureReason?: string;
    };
  };
  lastUpdated: string;
  dataPoints: Array<{
    timestamp: string;
    total: number;
    successful: number;
    failed: number;
    running: number;
    canceled: number;
    crashed: number;
  }>;
}

class N8nObserver {
  private readonly apiUrl = 'https://nmsaiagents.app.n8n.cloud/api/v1/executions?limit=100';
  private readonly pollInterval = 15000; // 15 seconds
  private readonly dataDir = './data';
  private readonly apiKey: string;
  private statistics: Statistics;
  private currentMonth: string;
  private isRunning = false;
  private seenExecutionIds: Set<string> = new Set();

  constructor() {
    this.apiKey = process.env.N8N_API_KEY!; // We know it exists due to validation above
    this.currentMonth = this.getCurrentMonth();
    this.statistics = this.initializeStatistics();
    this.ensureDataDirectory();
  }

  private getCurrentMonth(): string {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    return `${year}-${month}`;
  }

  private ensureDataDirectory(): void {
    if (!fs.existsSync(this.dataDir)) {
      fs.mkdirSync(this.dataDir, { recursive: true });
    }
  }

  private initializeStatistics(): Statistics {
    return {
      totalExecutions: 0,
      successfulExecutions: 0,
      failedExecutions: 0,
      runningExecutions: 0,
      canceledExecutions: 0,
      crashedExecutions: 0,
      workflows: {},
      lastUpdated: new Date().toISOString(),
      dataPoints: []
    };
  }

  private async fetchExecutions(): Promise<Execution[]> {
    try {
      console.log(`[${new Date().toISOString()}] Fetching executions from API...`);
      
      const headers: Record<string, string> = {
        'Accept': 'application/json',
        'Content-Type': 'application/json'
      };

      // Add API key (we know it exists due to validation at startup)
      headers['X-N8N-API-KEY'] = this.apiKey;

      const response: AxiosResponse<ExecutionsResponse> = await axios.get(this.apiUrl, {
        headers,
        timeout: 10000 // 10 second timeout
      });
      
      // Log response structure for debugging
      if (response.data && response.data.data) {
        console.log(`✅ Fetched ${response.data.data.length} executions`);
        if (response.data.data.length > 0) {
        console.log('📋 Sample execution structure:', {
          id: response.data.data[0].id,
          status: response.data.data[0].status,
          workflowId: response.data.data[0].workflowId,
          hasWorkflowData: !!response.data.data[0].workflowData,
          workflowDataKeys: response.data.data[0].workflowData ? Object.keys(response.data.data[0].workflowData) : 'none',
          hasError: !!response.data.data[0].error,
          hasData: !!response.data.data[0].data,
          allKeys: Object.keys(response.data.data[0])
        });
        }
      }
      
      return response.data.data || [];
    } catch (error) {
      if (axios.isAxiosError(error)) {
        if (error.response?.status === 401) {
          console.error('❌ Authentication failed. Please check your N8N_API_KEY environment variable.');
        } else if (error.response?.status === 403) {
          console.error('❌ Access forbidden. Check if your API key has the required permissions.');
        } else if (error.code === 'ECONNABORTED') {
          console.error('❌ Request timeout. The API server might be slow or unreachable.');
        } else {
          console.error(`❌ API Error ${error.response?.status}:`, error.response?.data || error.message);
        }
      } else {
        console.error('❌ Unexpected error:', error);
      }
      throw error;
    }
  }

  private updateStatistics(executions: Execution[]): void {
    const now = new Date().toISOString();
    
    // Store previous state for incremental tracking
    const previousExecutions = this.statistics.totalExecutions;
    const previousWorkflows = { ...this.statistics.workflows };
    
    // Reset current snapshot counters (for current API response)
    this.statistics.successfulExecutions = 0;
    this.statistics.failedExecutions = 0;
    this.statistics.runningExecutions = 0;
    this.statistics.canceledExecutions = 0;
    this.statistics.crashedExecutions = 0;
    
    // Keep workflow data but reset current snapshot counters
    // Note: We'll update cumulative counts during execution processing

    // Process each execution
    executions.forEach((execution, index) => {
      try {
      // Count by status (current snapshot from API)
      switch (execution.status) {
        case 'success':
          this.statistics.successfulExecutions++;
          break;
        case 'error':
        case 'crashed':
          this.statistics.failedExecutions++;
          break;
        case 'running':
          this.statistics.runningExecutions++;
          break;
        case 'canceled':
          this.statistics.canceledExecutions++;
          break;
      }

      // Count by workflow
      const workflowId = execution.workflowId;
      if (!this.statistics.workflows[workflowId]) {
        const workflowName = execution.workflowData?.name || `Workflow ${workflowId}`;
        this.statistics.workflows[workflowId] = {
          name: workflowName,
          executions: 0,
          successful: 0,
          failed: 0,
          lastKnownFailure: undefined,
          lastKnownExecution: undefined,
          lastFailureReason: undefined
        };
      }

      // Only count if this is a new execution
      const isNewExecution = !this.seenExecutionIds.has(execution.id);
      
      if (isNewExecution) {
        this.statistics.workflows[workflowId].executions++;
        
        if (execution.status === 'success') {
          this.statistics.workflows[workflowId].successful++;
        } else if (execution.status === 'error' || execution.status === 'crashed') {
          this.statistics.workflows[workflowId].failed++;
        }
      }
      
      // Always update last known execution timestamp (for any execution we see)
      this.statistics.workflows[workflowId].lastKnownExecution = execution.startedAt;
      
      // Update last known failure info only for failed executions (new or existing)
      if (execution.status === 'error' || execution.status === 'crashed') {
        this.statistics.workflows[workflowId].lastKnownFailure = execution.startedAt;
        
        // Extract failure reason from error data
        if (execution.error?.message) {
          this.statistics.workflows[workflowId].lastFailureReason = execution.error.message;
        } else if (execution.data && typeof execution.data === 'object') {
          // Try to extract error message from execution data
          const errorMessage = execution.data.error?.message || 
                             execution.data.message || 
                             `Execution ${execution.status}`;
          this.statistics.workflows[workflowId].lastFailureReason = errorMessage;
        } else {
          this.statistics.workflows[workflowId].lastFailureReason = `Execution ${execution.status}`;
        }
      }
      } catch (error) {
        console.warn(`⚠️  Error processing execution ${index}:`, error);
        console.warn('Execution data:', JSON.stringify(execution, null, 2));
      }
    });

    // Track new executions by checking execution IDs
    let newExecutionCount = 0;
    executions.forEach(execution => {
      if (!this.seenExecutionIds.has(execution.id)) {
        this.seenExecutionIds.add(execution.id);
        newExecutionCount++;
      }
    });
    
    // Update total executions incrementally
    this.statistics.totalExecutions += newExecutionCount;
    
    // Log new executions for debugging
    if (newExecutionCount > 0) {
      console.log(`📈 Found ${newExecutionCount} new executions (Total: ${this.statistics.totalExecutions})`);
    }
    
    // Log current snapshot vs total
    console.log(`📊 Current snapshot: ${executions.length} executions | Total cumulative: ${this.statistics.totalExecutions} executions`);

    // Add data point
    this.statistics.dataPoints.push({
      timestamp: now,
      total: this.statistics.totalExecutions,
      successful: this.statistics.successfulExecutions,
      failed: this.statistics.failedExecutions,
      running: this.statistics.runningExecutions,
      canceled: this.statistics.canceledExecutions,
      crashed: this.statistics.crashedExecutions
    });

    // Keep only last 5 data points to prevent file from growing too large
    if (this.statistics.dataPoints.length > 5) {
      this.statistics.dataPoints = this.statistics.dataPoints.slice(-5);
    }

    this.statistics.lastUpdated = now;
  }

  private async saveStatistics(): Promise<void> {
    const currentMonth = this.getCurrentMonth();
    
    // Check if month has changed
    if (currentMonth !== this.currentMonth) {
      console.log(`Month changed from ${this.currentMonth} to ${currentMonth}. Archiving previous month's data.`);
      
      // Save previous month's data
      const prevMonthFile = path.join(this.dataDir, `statistics-${this.currentMonth}.json`);
      await fs.writeJson(prevMonthFile, this.statistics, { spaces: 2 });
      
      // Reset statistics for new month
      this.statistics = this.initializeStatistics();
      this.currentMonth = currentMonth;
    }

    // Save current statistics
    const currentFile = path.join(this.dataDir, 'statistics.json');
    await fs.writeJson(currentFile, this.statistics, { spaces: 2 });
    
    console.log(`[${new Date().toISOString()}] Statistics saved:`, {
      total: this.statistics.totalExecutions,
      successful: this.statistics.successfulExecutions,
      failed: this.statistics.failedExecutions,
      running: this.statistics.runningExecutions,
      workflows: Object.keys(this.statistics.workflows).length
    });
  }

  private async loadExistingStatistics(): Promise<void> {
    const currentFile = path.join(this.dataDir, 'statistics.json');
    
    if (await fs.pathExists(currentFile)) {
      try {
        const existingData = await fs.readJson(currentFile);
        this.statistics = {
          ...this.initializeStatistics(),
          ...existingData,
          // Ensure dataPoints is an array
          dataPoints: existingData.dataPoints || []
        };
        console.log('Loaded existing statistics from file.');
      } catch (error) {
        console.warn('Could not load existing statistics, starting fresh:', error);
      }
    }
  }

  public async start(): Promise<void> {
    if (this.isRunning) {
      console.log('Observer is already running.');
      return;
    }

    this.isRunning = true;
    console.log('Starting n8n Observer...');
    console.log(`API URL: ${this.apiUrl}`);
    console.log(`Poll interval: ${this.pollInterval / 1000} seconds`);
    console.log(`Data directory: ${this.dataDir}`);
    
    // Display API key status (masked for security)
    const maskedKey = this.apiKey.length > 8 
      ? `${this.apiKey.substring(0, 4)}${'*'.repeat(this.apiKey.length - 8)}${this.apiKey.substring(this.apiKey.length - 4)}`
      : '*'.repeat(this.apiKey.length);
    console.log(`API Key: ${maskedKey} (${this.apiKey.length} characters)`);

    // Load existing statistics
    await this.loadExistingStatistics();

    // Initial data fetch
    try {
      const executions = await this.fetchExecutions();
      this.updateStatistics(executions);
      await this.saveStatistics();
    } catch (error) {
      console.error('Initial fetch failed:', error);
    }

    // Set up polling
    const poll = async () => {
      if (!this.isRunning) return;

      try {
        const executions = await this.fetchExecutions();
        this.updateStatistics(executions);
        await this.saveStatistics();
      } catch (error) {
        console.error('Polling error:', error);
      }

      // Schedule next poll
      setTimeout(poll, this.pollInterval);
    };

    // Start polling
    setTimeout(poll, this.pollInterval);
  }

  public stop(): void {
    console.log('Stopping n8n Observer...');
    this.isRunning = false;
  }
}

// Main execution
async function main() {
  const observer = new N8nObserver();

  // Handle graceful shutdown
  process.on('SIGINT', () => {
    console.log('\nReceived SIGINT. Gracefully shutting down...');
    observer.stop();
    process.exit(0);
  });

  process.on('SIGTERM', () => {
    console.log('\nReceived SIGTERM. Gracefully shutting down...');
    observer.stop();
    process.exit(0);
  });

  try {
    await observer.start();
  } catch (error) {
    console.error('Failed to start observer:', error);
    process.exit(1);
  }
}

// Run if this file is executed directly
if (require.main === module) {
  main().catch(console.error);
}

export { N8nObserver };
