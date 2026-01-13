/**
 * Property-based tests for the Atomic Schema System
 * 
 * Feature: atomic-architecture
 * Tests schema validation, serialization, and round-trip properties
 */

import * as fc from 'fast-check';
import { z } from 'zod';
import {
  BaseIOSchema,
  Schema,
  SchemaValidationError,
  BasicChatInputSchema,
  BasicChatOutputSchema,
  WebSearchInputSchema,
  WebSearchOutputSchema,
  QueryInputSchema,
  StructuredResponseOutputSchema,
} from '../../src/atomic/schema';

describe('Atomic Schema System - Property Tests', () => {
  /**
   * Feature: atomic-architecture, Property 1: Schema Validation Round-Trip
   * For any valid BaseIOSchema instance, serializing to JSON and parsing back
   * SHALL produce an equivalent instance with all fields preserved.
   * Validates: Requirements 1.1, 1.2, 1.3, 1.4, 1.5
   */
  describe('Property 1: Schema Validation Round-Trip', () => {
    it('BasicChatInputSchema round-trip preserves data', () => {
      fc.assert(
        fc.property(
          fc.string({ minLength: 1 }),
          (message) => {
            const original = BasicChatInputSchema.parse({ chat_message: message });
            const json = original.toJSON();
            const restored = BasicChatInputSchema.parse(json);
            
            expect(restored.chat_message).toBe(original.chat_message);
            expect(restored.toJSON()).toEqual(original.toJSON());
          }
        ),
        { numRuns: 100 }
      );
    });

    it('BasicChatOutputSchema round-trip preserves data', () => {
      fc.assert(
        fc.property(
          fc.string(),
          (message) => {
            const original = BasicChatOutputSchema.parse({ chat_message: message });
            const json = original.toJSON();
            const restored = BasicChatOutputSchema.parse(json);
            
            expect(restored.chat_message).toBe(original.chat_message);
          }
        ),
        { numRuns: 100 }
      );
    });

    it('WebSearchInputSchema round-trip preserves data', () => {
      fc.assert(
        fc.property(
          fc.record({
            query: fc.string({ minLength: 1 }),
            max_results: fc.integer({ min: 1, max: 100 }),
            language: fc.option(fc.string({ minLength: 2, maxLength: 5 }), { nil: undefined }),
            region: fc.option(fc.string({ minLength: 2, maxLength: 5 }), { nil: undefined }),
            safe_search: fc.option(fc.boolean(), { nil: undefined }),
          }),
          (data) => {
            const original = WebSearchInputSchema.parse(data);
            const json = original.toJSON();
            const restored = WebSearchInputSchema.parse(json);
            
            expect(restored.query).toBe(original.query);
            expect(restored.max_results).toBe(original.max_results);
          }
        ),
        { numRuns: 100 }
      );
    });

    it('QueryInputSchema round-trip preserves data', () => {
      fc.assert(
        fc.property(
          fc.record({
            query: fc.string({ minLength: 1 }),
            context: fc.option(fc.string(), { nil: undefined }),
            max_results: fc.option(fc.integer({ min: 1, max: 100 }), { nil: undefined }),
          }),
          (data) => {
            const original = QueryInputSchema.parse(data);
            const json = original.toJSON();
            const restored = QueryInputSchema.parse(json);
            
            expect(restored.query).toBe(original.query);
            expect(restored.context).toBe(original.context);
            expect(restored.max_results).toBe(original.max_results);
          }
        ),
        { numRuns: 100 }
      );
    });

    it('StructuredResponseOutputSchema round-trip preserves data', () => {
      fc.assert(
        fc.property(
          fc.record({
            answer: fc.string(),
            confidence: fc.float({ min: 0, max: 1, noNaN: true }),
            sources: fc.option(fc.array(fc.string()), { nil: undefined }),
          }),
          (data) => {
            const original = StructuredResponseOutputSchema.parse(data);
            const json = original.toJSON();
            const restored = StructuredResponseOutputSchema.parse(json);
            
            expect(restored.answer).toBe(original.answer);
            expect(restored.confidence).toBeCloseTo(original.confidence, 5);
          }
        ),
        { numRuns: 100 }
      );
    });

    it('JSON Schema generation produces valid schema', () => {
      const schemas = [
        BasicChatInputSchema,
        BasicChatOutputSchema,
        WebSearchInputSchema,
        QueryInputSchema,
        StructuredResponseOutputSchema,
      ];

      for (const SchemaClass of schemas) {
        const jsonSchema = SchemaClass.toJSONSchema();
        
        expect(jsonSchema).toBeDefined();
        expect(typeof jsonSchema).toBe('object');
        // JSON Schema should have $schema property
        expect(jsonSchema).toHaveProperty('$schema');
      }
    });
  });

  /**
   * Feature: atomic-architecture, Property 2: Schema Validation Rejects Invalid Data
   * For any data that does not conform to a schema's Zod definition,
   * attempting to parse it SHALL throw a validation error with a descriptive message.
   * Validates: Requirements 1.3
   */
  describe('Property 2: Schema Validation Rejects Invalid Data', () => {
    it('BasicChatInputSchema rejects empty strings', () => {
      expect(() => BasicChatInputSchema.parse({ chat_message: '' }))
        .toThrow(SchemaValidationError);
    });

    it('BasicChatInputSchema rejects missing chat_message', () => {
      expect(() => BasicChatInputSchema.parse({}))
        .toThrow(SchemaValidationError);
    });

    it('BasicChatInputSchema rejects non-string chat_message', () => {
      fc.assert(
        fc.property(
          fc.oneof(
            fc.integer(),
            fc.boolean(),
            fc.array(fc.string()),
            fc.constant(null)
          ),
          (invalidValue) => {
            expect(() => BasicChatInputSchema.parse({ chat_message: invalidValue }))
              .toThrow(SchemaValidationError);
          }
        ),
        { numRuns: 50 }
      );
    });

    it('WebSearchInputSchema rejects invalid max_results', () => {
      // Test zero and negative integers
      expect(() => WebSearchInputSchema.parse({ 
        query: 'test', 
        max_results: 0 
      })).toThrow(SchemaValidationError);

      expect(() => WebSearchInputSchema.parse({ 
        query: 'test', 
        max_results: -1 
      })).toThrow(SchemaValidationError);

      // Test non-integer values
      expect(() => WebSearchInputSchema.parse({ 
        query: 'test', 
        max_results: 'ten' 
      })).toThrow(SchemaValidationError);

      expect(() => WebSearchInputSchema.parse({ 
        query: 'test', 
        max_results: null 
      })).toThrow(SchemaValidationError);
    });

    it('StructuredResponseOutputSchema rejects confidence outside 0-1', () => {
      // Test values above 1
      expect(() => StructuredResponseOutputSchema.parse({
        answer: 'test',
        confidence: 1.5,
      })).toThrow(SchemaValidationError);

      // Test values below 0
      expect(() => StructuredResponseOutputSchema.parse({
        answer: 'test',
        confidence: -0.5,
      })).toThrow(SchemaValidationError);

      // Test edge cases
      expect(() => StructuredResponseOutputSchema.parse({
        answer: 'test',
        confidence: 100,
      })).toThrow(SchemaValidationError);

      expect(() => StructuredResponseOutputSchema.parse({
        answer: 'test',
        confidence: -100,
      })).toThrow(SchemaValidationError);
    });

    it('SchemaValidationError contains descriptive information', () => {
      try {
        BasicChatInputSchema.parse({ chat_message: 123 });
        fail('Should have thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(SchemaValidationError);
        const validationError = error as SchemaValidationError;
        expect(validationError.field).toBeDefined();
        expect(validationError.message).toBeTruthy();
        expect(validationError.issues).toBeDefined();
        expect(validationError.issues.length).toBeGreaterThan(0);
      }
    });

    it('validate() returns false for invalid data without throwing', () => {
      fc.assert(
        fc.property(
          fc.oneof(
            fc.integer(),
            fc.boolean(),
            fc.constant(null),
            fc.constant(undefined)
          ),
          (invalidData) => {
            expect(BasicChatInputSchema.validate(invalidData)).toBe(false);
            expect(BasicChatInputSchema.validate({ chat_message: invalidData })).toBe(false);
          }
        ),
        { numRuns: 50 }
      );
    });

    it('safeParse() returns error object for invalid data', () => {
      const result = BasicChatInputSchema.safeParse({ chat_message: 123 });
      
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toBeInstanceOf(SchemaValidationError);
      }
    });
  });

  /**
   * Feature: atomic-architecture, Property 10: Built-in Schema Inheritance
   * For all built-in schemas, they SHALL be instances of BaseIOSchema.
   * Validates: Requirements 9.4
   */
  describe('Property 10: Built-in Schema Inheritance', () => {
    it('BasicChatInputSchema instances extend BaseIOSchema', () => {
      const instance = BasicChatInputSchema.parse({ chat_message: 'test' });
      expect(instance).toBeInstanceOf(BaseIOSchema);
      expect(typeof instance.toJSON).toBe('function');
      expect(instance.toJSON()).toEqual(expect.any(Object));
    });

    it('BasicChatOutputSchema instances extend BaseIOSchema', () => {
      const instance = BasicChatOutputSchema.parse({ chat_message: 'test' });
      expect(instance).toBeInstanceOf(BaseIOSchema);
      expect(typeof instance.toJSON).toBe('function');
    });

    it('WebSearchInputSchema instances extend BaseIOSchema', () => {
      const instance = WebSearchInputSchema.parse({ query: 'test' });
      expect(instance).toBeInstanceOf(BaseIOSchema);
      expect(typeof instance.toJSON).toBe('function');
    });

    it('QueryInputSchema instances extend BaseIOSchema', () => {
      const instance = QueryInputSchema.parse({ query: 'test' });
      expect(instance).toBeInstanceOf(BaseIOSchema);
      expect(typeof instance.toJSON).toBe('function');
    });

    it('StructuredResponseOutputSchema instances extend BaseIOSchema', () => {
      const instance = StructuredResponseOutputSchema.parse({ answer: 'test', confidence: 0.5 });
      expect(instance).toBeInstanceOf(BaseIOSchema);
      expect(typeof instance.toJSON).toBe('function');
    });

    it('All built-in schemas have static parse method', () => {
      expect(typeof BasicChatInputSchema.parse).toBe('function');
      expect(typeof BasicChatOutputSchema.parse).toBe('function');
      expect(typeof WebSearchInputSchema.parse).toBe('function');
      expect(typeof QueryInputSchema.parse).toBe('function');
      expect(typeof StructuredResponseOutputSchema.parse).toBe('function');
    });

    it('All built-in schemas have static validate method', () => {
      expect(typeof BasicChatInputSchema.validate).toBe('function');
      expect(typeof BasicChatOutputSchema.validate).toBe('function');
      expect(typeof WebSearchInputSchema.validate).toBe('function');
      expect(typeof QueryInputSchema.validate).toBe('function');
      expect(typeof StructuredResponseOutputSchema.validate).toBe('function');
    });

    it('All built-in schemas have static toJSONSchema method', () => {
      expect(typeof BasicChatInputSchema.toJSONSchema).toBe('function');
      expect(BasicChatInputSchema.toJSONSchema()).toBeDefined();
      
      expect(typeof BasicChatOutputSchema.toJSONSchema).toBe('function');
      expect(BasicChatOutputSchema.toJSONSchema()).toBeDefined();
      
      expect(typeof WebSearchInputSchema.toJSONSchema).toBe('function');
      expect(WebSearchInputSchema.toJSONSchema()).toBeDefined();
    });
  });
});
