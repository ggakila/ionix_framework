/**
 * Property-Based Tests for Tool System
 * Feature: ionix-framework, Property 11: Tool Schema Validation
 * Feature: ionix-framework, Property 12: Tool Metadata Completeness
 */

import * as fc from 'fast-check';
import { ToolValidator } from '../../src/tool/ToolValidator';
import { ToolSpec, ToolMetadata } from '../../src/types/tool';
import { ValidationError } from '../../src/types/error';

describe('Tool System Properties', () => {
  const validator = new ToolValidator();

  // Arbitrary for valid tool names
  const validToolName = fc.string({ minLength: 1, maxLength: 30 })
    .filter(s => /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(s));

  // Arbitrary for valid semantic versions
  const validVersion = fc.tuple(
    fc.integer({ min: 0, max: 99 }),
    fc.integer({ min: 0, max: 99 }),
    fc.integer({ min: 0, max: 99 })
  ).map(([major, minor, patch]) => `${major}.${minor}.${patch}`);

  // Arbitrary for valid categories
  const validCategory = fc.string({ minLength: 1, maxLength: 20 })
    .filter(s => /^[a-z][a-z0-9_-]*$/.test(s));

  // Arbitrary for valid tags
  const validTag = fc.string({ minLength: 1, maxLength: 20 })
    .filter(s => /^[a-z][a-z0-9_-]*$/.test(s));

  it('Property 11: Tool Schema Validation - For any tool with defined input/output schemas, all inputs and outputs should be validated against their respective JSON schemas', () => {
    // Feature: ionix-framework, Property 11: Tool Schema Validation
    fc.assert(fc.property(
      fc.record({
        name: validToolName,
        version: validVersion,
        hasInputSchema: fc.boolean(),
        hasOutputSchema: fc.boolean(),
        inputValue: fc.oneof(
          fc.string(),
          fc.integer(),
          fc.boolean(),
          fc.record({ message: fc.string() })
        ),
        outputValue: fc.oneof(
          fc.string(),
          fc.integer(),
          fc.boolean(),
          fc.record({ result: fc.string() })
        ),
      }),
      ({ name, version, hasInputSchema, hasOutputSchema, inputValue, outputValue }) => {
        const spec: ToolSpec = {
          name,
          version,
        };

        // Add input schema if specified
        if (hasInputSchema) {
          spec.inputSchema = {
            type: 'object',
            properties: {
              message: { type: 'string' },
            },
            required: ['message'],
          };
        }

        // Add output schema if specified
        if (hasOutputSchema) {
          spec.outputSchema = {
            type: 'object',
            properties: {
              result: { type: 'string' },
            },
            required: ['result'],
          };
        }

        // Validate the spec itself
        validator.validateToolSpec(spec);

        // If input schema exists, validation should work
        if (hasInputSchema) {
          const validInput = { message: 'test' };
          expect(() => validator.validateToolInput(validInput, spec)).not.toThrow();

          // Invalid input should throw
          const invalidInput = { wrongField: 'test' };
          expect(() => validator.validateToolInput(invalidInput, spec)).toThrow(ValidationError);
        }

        // If output schema exists, validation should work
        if (hasOutputSchema) {
          const validOutput = { result: 'success' };
          expect(() => validator.validateToolOutput(validOutput, spec)).not.toThrow();

          // Invalid output should throw
          const invalidOutput = { wrongField: 'test' };
          expect(() => validator.validateToolOutput(invalidOutput, spec)).toThrow(ValidationError);
        }
      }
    ), { numRuns: 50 });
  });

  it('Property 12: Tool Metadata Completeness - For any registered tool, all required metadata fields should be present and valid', () => {
    // Feature: ionix-framework, Property 12: Tool Metadata Completeness
    fc.assert(fc.property(
      fc.record({
        name: validToolName,
        version: validVersion,
        category: validCategory,
        tags: fc.array(validTag, { minLength: 1, maxLength: 5 }),
        hasAuthor: fc.boolean(),
        hasDocumentation: fc.boolean(),
        hasRequirements: fc.boolean(),
      }),
      ({ name, version, category, tags, hasAuthor, hasDocumentation, hasRequirements }) => {
        const metadata: ToolMetadata = {
          category,
          tags,
        };

        if (hasAuthor) {
          metadata.author = 'Test Author';
        }

        if (hasDocumentation) {
          metadata.documentation = 'https://example.com/docs';
        }

        if (hasRequirements) {
          metadata.requirements = ['node >= 18'];
        }

        const spec: ToolSpec = {
          name,
          version,
          metadata,
        };

        // Validation should pass for valid metadata
        expect(() => validator.validateToolSpec(spec)).not.toThrow();

        // Verify metadata is complete
        expect(spec.metadata?.category).toBeDefined();
        expect(spec.metadata?.tags).toBeDefined();
        expect(spec.metadata?.tags?.length).toBeGreaterThan(0);
      }
    ), { numRuns: 50 });
  });

  it('should reject invalid tool names', () => {
    fc.assert(fc.property(
      fc.oneof(
        fc.constant(''),
        fc.constant('123invalid'),
        fc.constant('invalid name'),
        fc.constant('invalid.name'),
        fc.constant('invalid@name'),
      ),
      (invalidName) => {
        const spec: ToolSpec = {
          name: invalidName,
          version: '1.0.0',
        };

        expect(() => validator.validateToolSpec(spec)).toThrow(ValidationError);
      }
    ), { numRuns: 20 });
  });

  it('should reject invalid versions', () => {
    fc.assert(fc.property(
      fc.oneof(
        fc.constant(''),
        fc.constant('1.0'),
        fc.constant('v1.0.0'),
        fc.constant('1.0.0.0'),
        fc.constant('invalid'),
      ),
      (invalidVersion) => {
        const spec: ToolSpec = {
          name: 'validTool',
          version: invalidVersion,
        };

        expect(() => validator.validateToolSpec(spec)).toThrow(ValidationError);
      }
    ), { numRuns: 20 });
  });

  it('should accept valid semantic versions with prerelease', () => {
    fc.assert(fc.property(
      fc.tuple(
        fc.integer({ min: 0, max: 99 }),
        fc.integer({ min: 0, max: 99 }),
        fc.integer({ min: 0, max: 99 }),
        fc.option(fc.constantFrom('alpha', 'beta', 'rc'), { nil: undefined }),
        fc.option(fc.integer({ min: 1, max: 10 }), { nil: undefined }),
      ),
      ([major, minor, patch, prerelease, prereleaseNum]) => {
        let version = `${major}.${minor}.${patch}`;
        if (prerelease) {
          version += `-${prerelease}`;
          if (prereleaseNum !== undefined) {
            version += `.${prereleaseNum}`;
          }
        }

        const spec: ToolSpec = {
          name: 'validTool',
          version,
        };

        expect(() => validator.validateToolSpec(spec)).not.toThrow();
      }
    ), { numRuns: 30 });
  });

  it('should validate JSON schemas correctly', () => {
    const validSchemas = [
      { type: 'string' },
      { type: 'number' },
      { type: 'boolean' },
      { type: 'object', properties: { name: { type: 'string' } } },
      { type: 'array', items: { type: 'string' } },
    ];

    for (const schema of validSchemas) {
      const spec: ToolSpec = {
        name: 'testTool',
        version: '1.0.0',
        inputSchema: schema as any,
      };

      expect(() => validator.validateToolSpec(spec)).not.toThrow();
    }
  });
});
