/**
 * Jest Test Setup
 */

// Global test timeout
jest.setTimeout(30000);

// Mock console methods in tests to reduce noise
const originalConsole = console;

beforeEach(() => {
  // Reset console mocks before each test
  console.log = jest.fn();
  console.warn = jest.fn();
  console.error = jest.fn();
  console.debug = jest.fn();
});

afterEach(() => {
  // Restore console after each test
  console.log = originalConsole.log;
  console.warn = originalConsole.warn;
  console.error = originalConsole.error;
  console.debug = originalConsole.debug;
  
  // Clear all timers to prevent leaks
  jest.clearAllTimers();
});

// Global cleanup after all tests
afterAll(() => {
  // Ensure all timers are cleared
  jest.clearAllTimers();
});

// Global test utilities
(global as any).testUtils = {
  createMockLogger: () => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }),
  
  createMockMetrics: () => ({
    increment: jest.fn(),
    gauge: jest.fn(),
    histogram: jest.fn(),
    timing: jest.fn(),
  }),
  
  delay: (ms: number) => new Promise(resolve => setTimeout(resolve, ms)),
};