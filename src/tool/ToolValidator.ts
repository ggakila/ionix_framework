import Ajv from 'ajv';
import { JSONSchema7 } from 'json-schema';
import { ToolSpec, ToolMetadata } from '../types/tool';
import { ValidationError, ErrorCodes } from '../types/error';

export class ToolValidator {
  private ajv: Ajv;

  constructor() {
    this.ajv = new Ajv({
      allErrors: true,
      strict: false,
      validateFormats: false,
    });
  }

  validateToolSpec(spec: ToolSpec): void {
    // Validate required fields
    this.validateRequiredFields(spec);

    // Validate field formats
    this.validateSemantics(spec);

    // Validate schemas if present
    if (spec.inputSchema) {
      this.validateJsonSchema(spec.inputSchema, 'inputSchema');
    }

    if (spec.outputSchema) {
      this.validateJsonSchema(spec.outputSchema, 'outputSchema');
    }

    // Validate metadata if present
    if (spec.metadata) {
      this.validateMetadata(spec.metadata);
    }
  }

  validateToolInput(input: unknown, spec: ToolSpec): void {
    if (!spec.inputSchema) {
      return; // No schema to validate against
    }

    const validate = this.ajv.compile(spec.inputSchema as object);

    if (!validate(input)) {
      const errors = this.ajv.errorsText(validate.errors);
      throw new ValidationError(
        `Invalid tool input: ${errors}`,
        ErrorCodes.INVALID_INPUT
      );
    }
  }

  validateToolOutput(output: unknown, spec: ToolSpec): void {
    if (!spec.outputSchema) {
      return; // No schema to validate against
    }

    const validate = this.ajv.compile(spec.outputSchema as object);

    if (!validate(output)) {
      const errors = this.ajv.errorsText(validate.errors);
      throw new ValidationError(
        `Invalid tool output: ${errors}`,
        ErrorCodes.INVALID_INPUT
      );
    }
  }

  private validateRequiredFields(spec: ToolSpec): void {
    if (!spec.name) {
      throw new ValidationError(
        'Tool name is required',
        ErrorCodes.MISSING_REQUIRED_FIELD
      );
    }

    if (!spec.version) {
      throw new ValidationError(
        'Tool version is required',
        ErrorCodes.MISSING_REQUIRED_FIELD
      );
    }
  }

  private validateSemantics(spec: ToolSpec): void {
    // Validate name format
    if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(spec.name)) {
      throw new ValidationError(
        'Tool name must start with a letter and contain only letters, numbers, underscores, and hyphens',
        ErrorCodes.INVALID_FORMAT
      );
    }

    // Validate version format (semantic versioning with optional prerelease)
    if (!/^\d+\.\d+\.\d+(-[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)*)?(\+[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)*)?$/.test(spec.version)) {
      throw new ValidationError(
        'Tool version must follow semantic versioning (e.g., 1.0.0)',
        ErrorCodes.INVALID_FORMAT
      );
    }

    // Validate description length if present
    if (spec.description && spec.description.length > 1000) {
      throw new ValidationError(
        'Tool description must be 1000 characters or less',
        ErrorCodes.INVALID_FORMAT
      );
    }
  }

  private validateJsonSchema(schema: JSONSchema7, fieldName: string): void {
    try {
      this.ajv.compile(schema as object);
    } catch (error) {
      throw new ValidationError(
        `Invalid JSON Schema in ${fieldName}: ${(error as Error).message}`,
        ErrorCodes.INVALID_SCHEMA
      );
    }
  }

  validateMetadata(metadata: ToolMetadata): void {
    // Validate category
    if (!metadata.category) {
      throw new ValidationError(
        'Tool metadata must include a category',
        ErrorCodes.MISSING_REQUIRED_FIELD
      );
    }

    if (!/^[a-z][a-z0-9_-]*$/.test(metadata.category)) {
      throw new ValidationError(
        'Tool category must be lowercase and start with a letter',
        ErrorCodes.INVALID_FORMAT
      );
    }

    // Validate tags
    if (!metadata.tags || !Array.isArray(metadata.tags)) {
      throw new ValidationError(
        'Tool metadata must include tags array',
        ErrorCodes.MISSING_REQUIRED_FIELD
      );
    }

    if (metadata.tags.length === 0) {
      throw new ValidationError(
        'Tool metadata must include at least one tag',
        ErrorCodes.INVALID_INPUT
      );
    }

    for (const tag of metadata.tags) {
      if (!/^[a-z][a-z0-9_-]*$/.test(tag)) {
        throw new ValidationError(
          `Invalid tag format: ${tag}. Tags must be lowercase and start with a letter`,
          ErrorCodes.INVALID_FORMAT
        );
      }
    }

    // Validate author if present
    if (metadata.author && metadata.author.length > 100) {
      throw new ValidationError(
        'Tool author must be 100 characters or less',
        ErrorCodes.INVALID_FORMAT
      );
    }

    // Validate documentation URL if present
    if (metadata.documentation) {
      try {
        new URL(metadata.documentation);
      } catch {
        throw new ValidationError(
          'Tool documentation must be a valid URL',
          ErrorCodes.INVALID_FORMAT
        );
      }
    }
  }

  static createToolSpec(
    name: string,
    version: string,
    options?: Partial<Omit<ToolSpec, 'name' | 'version'>>
  ): ToolSpec {
    return {
      name,
      version,
      description: options?.description,
      inputSchema: options?.inputSchema,
      outputSchema: options?.outputSchema,
      metadata: options?.metadata,
    };
  }
}