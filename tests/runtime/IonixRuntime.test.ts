/**
 * Ionix Runtime Tests
 */

import { IonixRuntime } from '../../src/runtime/IonixRuntime';
import { createRuntime, defaultConfig } from '../../src/utils/factory';
import { ValidationError, ExecutionError } from '../../src/types/error';

describe('IonixRuntime', () => {
  let runtime: IonixRuntime;

  beforeEach(async () => {
    runtime = await createRuntime() as IonixRuntime;
  });

  afterEach(async () => {
    if (runtime) {
      try {
        await runtime.stop();
      } catch (error) {
        // Ignore errors during cleanup
      }
    }
  });

  describe('Lifecycle Management', () => {
    it('should start and stop successfully', async () => {
      await runtime.start();
      expect(runtime.getMetadata().startedAt).toBeDefined();

      await runtime.stop();
    });

    it('should throw error when starting already started runtime', async () => {
      await runtime.start();
      
      await expect(runtime.start()).rejects.toThrow(ValidationError);
    });

    it('should handle stop when not started', async () => {
      // Should not throw
      await runtime.stop();
    });
  });

  describe('Workflow Management', () => {
    beforeEach(async () => {
      await runtime.start();
    });

    it('should register a valid workflow', async () => {
      const workflow = {
        id: 'test-workflow',
        name: 'Test Workflow',
        version: '1.0.0',
        trigger: {
          type: 'manual' as const,
          config: {},
        },
        steps: [
          {
            id: 'step1',
            type: 'tool' as const,
            config: { toolName: 'test-tool' },
          },
        ],
      };

      await expect(runtime.registerWorkflow(workflow)).resolves.not.toThrow();
    });

    it('should reject invalid workflow', async () => {
      const invalidWorkflow = {
        id: '',
        name: 'Test Workflow',
        version: '1.0.0',
        trigger: {
          type: 'manual' as const,
          config: {},
        },
        steps: [],
      };

      await expect(runtime.registerWorkflow(invalidWorkflow)).rejects.toThrow(ValidationError);
    });

    it('should execute a registered workflow', async () => {
      // First register the tool that the workflow uses
      const toolSpec = {
        name: 'test-tool',
        version: '1.0.0',
        description: 'A test tool',
        metadata: {
          category: 'test',
          tags: ['testing'],
        },
      };

      const transport = {
        type: 'local' as const,
        config: {
          modulePath: './test-tool.js',
        },
      };

      await runtime.registerTool(toolSpec, transport);

      const workflow = {
        id: 'test-workflow',
        name: 'Test Workflow',
        version: '1.0.0',
        trigger: {
          type: 'manual' as const,
          config: {},
        },
        steps: [
          {
            id: 'step1',
            type: 'tool' as const,
            config: { toolName: 'test-tool' },
          },
        ],
      };

      await runtime.registerWorkflow(workflow);
      
      const execution = await runtime.executeWorkflow('test-workflow', { input: 'test' });
      
      expect(execution.id).toBeDefined();
      expect(execution.workflowId).toBe('test-workflow');
      expect(execution.status).toBe('completed');
    });

    it('should reject execution of non-existent workflow', async () => {
      await expect(runtime.executeWorkflow('non-existent')).rejects.toThrow(ValidationError);
    });
  });

  describe('Tool Management', () => {
    beforeEach(async () => {
      await runtime.start();
    });

    it('should register a valid tool', async () => {
      const toolSpec = {
        name: 'test-tool',
        version: '1.0.0',
        description: 'A test tool',
        metadata: {
          category: 'test',
          tags: ['testing'],
        },
      };

      const transport = {
        type: 'local' as const,
        config: {
          modulePath: './test-tool.js',
        },
      };

      await expect(runtime.registerTool(toolSpec, transport)).resolves.not.toThrow();
    });

    it('should reject invalid tool spec', async () => {
      const invalidToolSpec = {
        name: '',
        version: '1.0.0',
      };

      const transport = {
        type: 'local' as const,
        config: {
          modulePath: './test-tool.js',
        },
      };

      await expect(runtime.registerTool(invalidToolSpec, transport)).rejects.toThrow(ValidationError);
    });

    it('should list registered tools', async () => {
      const toolSpec = {
        name: 'test-tool',
        version: '1.0.0',
        metadata: {
          category: 'test',
          tags: ['testing'],
        },
      };

      const transport = {
        type: 'local' as const,
        config: {
          modulePath: './test-tool.js',
        },
      };

      await runtime.registerTool(toolSpec, transport);
      
      const tools = await runtime.listTools();
      expect(tools).toHaveLength(1);
      expect(tools[0].name).toBe('test-tool');
    });
  });

  describe('Agent Management', () => {
    beforeEach(async () => {
      await runtime.start();
    });

    it('should create a valid agent', async () => {
      // First register the tool that the agent uses
      const toolSpec = {
        name: 'test-tool',
        version: '1.0.0',
        description: 'A test tool',
        metadata: {
          category: 'test',
          tags: ['testing'],
        },
      };

      const transport = {
        type: 'local' as const,
        config: {
          modulePath: './test-tool.js',
        },
      };

      await runtime.registerTool(toolSpec, transport);

      const agentConfig = {
        name: 'test-agent',
        llmProvider: 'openai',
        model: 'gpt-4',
        allowedTools: ['test-tool'],
      };

      const agent = await runtime.createAgent(agentConfig);
      
      expect(agent.id).toBeDefined();
      expect(agent.name).toBe('test-agent');
      expect(agent.config.llmProvider).toBe('openai');
    });

    it('should reject invalid agent config', async () => {
      const invalidConfig = {
        name: '',
        llmProvider: 'openai',
        model: 'gpt-4',
        allowedTools: 'not-an-array' as any,
      };

      await expect(runtime.createAgent(invalidConfig)).rejects.toThrow(ValidationError);
    });
  });

  describe('Credential Management', () => {
    beforeEach(async () => {
      await runtime.start();
    });

    it('should set a valid credential', async () => {
      const credential = {
        type: 'api_key' as const,
        data: {
          key: 'test-api-key',
        },
      };

      await expect(runtime.setCredential('test-scope', credential)).resolves.not.toThrow();
    });

    it('should reject invalid credential', async () => {
      const invalidCredential = {
        type: 'invalid' as any,
        data: {},
      };

      await expect(runtime.setCredential('test-scope', invalidCredential)).rejects.toThrow(ValidationError);
    });
  });

  describe('Runtime Metadata', () => {
    it('should return runtime metadata', async () => {
      const metadata = runtime.getMetadata();
      
      expect(metadata.version).toBeDefined();
      expect(metadata.uptime).toBeGreaterThanOrEqual(0);
      expect(metadata.activeWorkflows).toBe(0);
      expect(metadata.registeredTools).toBe(0);
      expect(metadata.activeAgents).toBe(0);
    });
  });
});