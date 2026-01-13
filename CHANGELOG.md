# Changelog

All notable changes to the Ionix Framework will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0-beta.2] - 2026-01-13

### Added

#### Atomic Architecture
Complete rewrite of the agent system following atomic, developer-centric patterns:

- **Production-Ready LLM Clients**
  - OpenAI Client with streaming, retries, timeouts, organization support
  - Anthropic Client with Claude 3.5 support and streaming
  - Gemini Client with Google AI API integration
  - Ollama Client for local models (no API key required)
  - Provider Adapter for bridging legacy Ionix providers

- **Quick-Start Factory Functions**
  - `createOpenAIAgent(apiKey, options)` - One-liner OpenAI agent
  - `createAnthropicAgent(apiKey, options)` - One-liner Anthropic agent
  - `createGeminiAgent(apiKey, options)` - One-liner Gemini agent
  - `createOllamaAgent(options)` - One-liner local model agent
  - `createChatAgent({ provider, apiKey, ... })` - Universal factory

- **Schema System**
  - BaseIOSchema with Zod validation
  - @Schema decorator for class-based schemas
  - Built-in BasicChatInputSchema and BasicChatOutputSchema
  - WebSearchInputSchema and WebSearchOutputSchema
  - JSON Schema generation for MCP compatibility

- **Context System**
  - ChatHistory with serialization and max message limits
  - SystemPromptGenerator with background, steps, output instructions
  - BaseContextProvider abstract class
  - CurrentTimeProvider, SearchResultsProvider, DataContextProvider

- **Agent System**
  - AtomicAgent with typed input/output schemas
  - Streaming support via runAsyncStream
  - Context provider injection
  - Automatic history management

- **Tool System**
  - AtomicTool abstract class with MCP compatibility
  - FunctionTool for simple function wrapping
  - AtomicToolRegistry with namespace support
  - Tool description generation for LLM function calling

- **Pipeline Orchestration**
  - Schema-compatible step chaining
  - Conditional branching support
  - Type-safe pipeline composition

- **API Gateway**
  - AgentRouter for REST and WebSocket endpoints
  - Authentication (API key, JWT, custom handlers)
  - Rate limiting and CORS configuration
  - Pre/post request hooks

- **Platform Adapters**
  - WhatsAppAdapter for WhatsApp Business API
  - TelegramAdapter for Telegram Bot API
  - SlackAdapter for Slack Events API
  - Session management across platforms

- **Web Tools**
  - WebSearchTool with multiple providers (Google, Bing, DuckDuckGo, SearXNG)
  - WebFetchTool for URL content retrieval
  - WebScrapeTool for structured data extraction

- **Error System**
  - SchemaValidationError with field context
  - AgentExecutionError with step tracking
  - ToolExecutionError with cause chaining
  - PipelineExecutionError, ContextProviderError, NetworkError

### Changed
- Restructured exports with `/atomic` subpath
- 385 tests passing (up from 234)
- Full TypeScript strict mode compliance

### Fixed
- All TypeScript compilation errors resolved
- Consistent interface between LLM providers and agents

---

## [0.2.0-beta.1] - 2026-01-13

### Changed
- Development Preview Release - Marked as beta to indicate active development
- Updated README with prototype/development phase disclaimer
- Added roadmap section to README

### Enhanced
- LLM Providers - All providers now make real HTTP calls:
  - OpenAI provider with full streaming and tool calling support
  - Anthropic provider with Claude 3.5 support
  - Google Gemini provider using official SDK
  - Local model provider (Ollama) with streaming
- Security - Added SandboxController for agent sandboxing with resource limits
- Testing - 234 tests passing including property-based tests

### Fixed
- Consistent version numbers across all files
- Clean build with no TypeScript errors

---

## [0.1.3] - 2026-01-12

### Added
- Enhanced CLI Experience with colorful animations and pixel art:
  - Animated IONIX logo with gradient colors
  - Pixel art icons throughout the interface
  - Gradient styling for all CLI questions and prompts
  - Improved visual hierarchy with brand colors

### Enhanced
- Model Selection System:
  - Comprehensive model registry with accurate model lists per provider
  - OpenAI: GPT-4o, GPT-4-turbo, GPT-4, GPT-3.5-turbo
  - Anthropic: Claude-3.5-sonnet, Claude-3-opus, Claude-3-haiku
  - Gemini: gemini-2.0-flash-exp, gemini-1.5-pro, gemini-1.5-flash
  - Local: llama3.1:8b, llama3:8b, codellama:7b, mistral:7b
  - Interactive model selection for each chosen provider
  - Proper model recommendations and pricing information

### Fixed
- Model Selection Bug: Fixed issue where Gemini provider was using GPT-4 model
- CLI Generation: Projects now use correct models based on selected provider
- Demo Apps: Updated demo-app and test-gemini-app to use correct models
- Type Safety: Fixed TypeScript errors in CLI commands

### Changed
- Visual Design: Replaced all emojis with consistent pixel art icons
- Color Scheme: Applied brand gradient colors throughout CLI interface
- Section Headers: Updated all section headers to use pixel art styling

---

## [0.1.2] - 2026-01-11

### Added
- Google Gemini LLM provider integration with full support for:
  - Gemini Pro and Gemini Flash models
  - Chat completions and streaming
  - Tool calling (function calling)
  - Seamless out-of-the-box setup with GEMINI_API_KEY
- Gemini option in CLI interactive setup

### Fixed
- Fixed CLI banner ASCII art to display "IONIX" instead of "AGENTX"

---

## [0.1.1] - 2026-01-11

### Fixed
- Fixed CLI banner ASCII art to display "IONIX" instead of "AGENTX"

---

## [0.1.0] - 2026-01-11

### Changed
- Renamed framework from AgentX to Ionix
- Updated all references, class names, and documentation
- Updated package name to @ggakila/ionix-framework
- Updated CLI commands to use 'ionix' and 'create-ionix'
- Updated author information and contact details

### Added

#### Core Framework
- Initial release of Ionix Framework
- AI Agent System with native LLM integration
- Workflow Engine with DAG-based execution
- Tool Registry for extensible integrations
- Transport Layer (HTTP, WebSocket, Queue, Local)
- Security System with RBAC, rate limiting, and audit logging

#### LLM Providers
- OpenAI integration (GPT-4, GPT-3.5)
- Anthropic integration (Claude 3)
- Local Model support (Ollama, LM Studio)

#### Integrations (15+)
- HTTP/REST - API calls and responses
- Webhooks - Send and receive webhooks
- Slack - Complete Slack API integration
- WhatsApp - WhatsApp Business API
- Telegram - Telegram Bot API
- Email - SMTP email sending
- SQL Databases - PostgreSQL, MySQL, SQLite
- MongoDB - NoSQL database integration
- Redis - Caching and session storage
- Amazon S3 - File storage and retrieval
- File System - Local file operations
- Google Docs - Document creation and editing
- Google Sheets - Spreadsheet operations
- Google Drive - File management
- Scheduler - Cron jobs and scheduled tasks

#### Payment Processing
- Stripe - Global card payments and subscriptions
- PayPal - Digital wallet and card processing
- M-Pesa - Kenya mobile money (Safaricom STK Push)

#### Security Features
- JWT Authentication - Token-based authentication
- API Key Authentication - Secure API access
- RBAC - Role-based access control
- Rate Limiting - API abuse prevention
- Input Validation - Schema-based validation with Joi
- Audit Logging - Security event tracking
- HTTPS Only - Security headers and TLS enforcement
- Credential Manager - Encrypted credential storage with AES-256-GCM

#### CLI Tools
- Interactive Setup - create-next-app style project creation
- Project Scaffolding - Complete project templates
- Code Generation - Boilerplate generation for tools, workflows, agents
- Deployment Support - Docker, Kubernetes, AWS Lambda, Vercel configs

#### Deployment Options
- Docker - Multi-stage builds with security best practices
- Kubernetes - Complete K8s manifests
- AWS Lambda - Serverless deployment
- Vercel - Edge deployment
- Railway - One-click deployment
- Systemd - Linux service configuration

#### Developer Experience
- TypeScript First - Full type safety and IntelliSense
- Property-Based Testing - 136 tests with fast-check
- Comprehensive Documentation - README, API docs, examples
- Error Handling - Detailed error messages and logging
- Code Quality - ESLint, Prettier, strict TypeScript

### Technical Details
- Node.js: >=18.0.0 required
- TypeScript: 5.0+ with strict mode
- Testing: Jest with 136 passing tests
- Package: Scoped as @ggakila/ionix-framework
- License: MIT

---

## [Unreleased]

### Planned Features
- Workflow Visual Editor - Web-based workflow designer
- Monitoring Dashboard - Real-time metrics and logging
- Plugin Marketplace - Community-driven integrations
- Multi-language Support - Python, Go, Rust SDKs
- Workflow Templates - Pre-built automation templates
- Mobile SDK - React Native integration
- A/B Testing - Built-in experimentation framework
- Advanced Analytics - Usage metrics and insights

---

Documentation and support information available in the package README.
