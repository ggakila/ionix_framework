/**
 * Property-Based Tests for Docker Configuration Security
 * Feature: llm-provider-implementation
 * 
 * Property 10: Docker Config Security Constraints
 * 
 * Validates: Requirements 9.2, 9.3, 9.4
 */

import * as fc from 'fast-check';
import {
  generateDockerfile,
  generateDockerCompose,
  validateDockerSecurity,
  validateComposeSecurityConfig,
  DockerConfig,
} from '../../src/cli/DockerDeployment';

describe('Docker Security Properties', () => {
  describe('Property 10: Docker Config Security Constraints', () => {
    // Arbitrary for valid project names
    const validProjectName = fc.string({ minLength: 1, maxLength: 50 })
      .filter(s => /^[a-z0-9][a-z0-9-]*[a-z0-9]$|^[a-z0-9]$/.test(s));

    // Arbitrary for valid port numbers
    const validPort = fc.integer({ min: 1024, max: 65535 });

    // Arbitrary for valid Node versions
    const validNodeVersion = fc.constantFrom('16', '18', '20', '22');

    // Arbitrary for memory limits
    const validMemoryLimit = fc.constantFrom('256m', '512m', '1g', '2g');

    // Arbitrary for CPU limits
    const validCpuLimit = fc.constantFrom('0.25', '0.5', '1', '2');

    // Full config arbitrary
    const validDockerConfig = fc.record({
      projectName: validProjectName,
      nodeVersion: fc.option(validNodeVersion, { nil: undefined }),
      port: fc.option(validPort, { nil: undefined }),
      nonRootUser: fc.option(fc.boolean(), { nil: undefined }),
      healthCheck: fc.option(fc.boolean(), { nil: undefined }),
      resourceLimits: fc.option(
        fc.record({
          memory: fc.option(validMemoryLimit, { nil: undefined }),
          cpus: fc.option(validCpuLimit, { nil: undefined }),
        }),
        { nil: undefined }
      ),
    });

    /**
     * Property 10.1: Generated Dockerfile uses non-root user by default
     * Validates: Requirement 9.2
     */
    it('should generate Dockerfile with non-root user by default', () => {
      // Feature: llm-provider-implementation, Property 10: Docker Config Security Constraints
      fc.assert(
        fc.property(
          validProjectName,
          (projectName) => {
            const dockerfile = generateDockerfile({ projectName });
            
            // Should contain USER directive
            expect(dockerfile).toContain('USER ionix');
            
            // Should create non-root user
            expect(dockerfile).toContain('adduser');
            expect(dockerfile).toContain('addgroup');
            
            // Should set ownership
            expect(dockerfile).toContain('chown');
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property 10.2: Generated Dockerfile includes health check by default
     * Validates: Requirement 9.2
     */
    it('should generate Dockerfile with health check by default', () => {
      // Feature: llm-provider-implementation, Property 10: Docker Config Security Constraints
      fc.assert(
        fc.property(
          validProjectName,
          validPort,
          (projectName, port) => {
            const dockerfile = generateDockerfile({ projectName, port });
            
            // Should contain HEALTHCHECK
            expect(dockerfile).toContain('HEALTHCHECK');
            expect(dockerfile).toContain('--interval=');
            expect(dockerfile).toContain('--timeout=');
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property 10.3: Generated docker-compose includes resource limits
     * Validates: Requirement 9.3
     */
    it('should generate docker-compose with resource limits', () => {
      // Feature: llm-provider-implementation, Property 10: Docker Config Security Constraints
      fc.assert(
        fc.property(
          validProjectName,
          validMemoryLimit,
          validCpuLimit,
          (projectName, memory, cpus) => {
            const compose = generateDockerCompose({
              projectName,
              resourceLimits: { memory, cpus },
            });
            
            // Should contain resource limits
            expect(compose).toContain('limits:');
            expect(compose).toContain('memory:');
            expect(compose).toContain('cpus:');
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property 10.4: Generated docker-compose includes security options
     * Validates: Requirement 9.2
     */
    it('should generate docker-compose with security options', () => {
      // Feature: llm-provider-implementation, Property 10: Docker Config Security Constraints
      fc.assert(
        fc.property(
          validProjectName,
          (projectName) => {
            const compose = generateDockerCompose({ projectName });
            
            // Should contain no-new-privileges
            expect(compose).toContain('no-new-privileges:true');
            
            // Should contain security_opt section
            expect(compose).toContain('security_opt:');
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property 10.5: Generated docker-compose includes network isolation
     * Validates: Requirement 9.4
     */
    it('should generate docker-compose with network isolation', () => {
      // Feature: llm-provider-implementation, Property 10: Docker Config Security Constraints
      fc.assert(
        fc.property(
          validProjectName,
          (projectName) => {
            const compose = generateDockerCompose({ projectName });
            
            // Should define custom network
            expect(compose).toContain('networks:');
            expect(compose).toContain('ionix-internal');
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property 10.6: Security validation detects missing non-root user
     * Validates: Requirement 9.2
     */
    it('should detect missing non-root user in Dockerfile', () => {
      // Feature: llm-provider-implementation, Property 10: Docker Config Security Constraints
      const insecureDockerfile = `
FROM node:18
WORKDIR /app
COPY . .
RUN npm install
CMD ["npm", "start"]
`;
      
      const validation = validateDockerSecurity(insecureDockerfile);
      
      // Should find the issue
      expect(validation.issues.some(i => 
        i.message.toLowerCase().includes('root')
      )).toBe(true);
      
      // Score should be reduced
      expect(validation.score).toBeLessThan(100);
    });

    /**
     * Property 10.7: Security validation detects missing resource limits
     * Validates: Requirement 9.3
     */
    it('should detect missing resource limits in docker-compose', () => {
      // Feature: llm-provider-implementation, Property 10: Docker Config Security Constraints
      const insecureCompose = `
version: '3.8'
services:
  app:
    build: .
    ports:
      - "3000:3000"
`;
      
      const validation = validateComposeSecurityConfig(insecureCompose);
      
      // Should find resource limit issue
      expect(validation.issues.some(i => 
        i.message.toLowerCase().includes('resource') || 
        i.message.toLowerCase().includes('limit')
      )).toBe(true);
      
      // Score should be reduced
      expect(validation.score).toBeLessThan(100);
    });

    /**
     * Property 10.8: Generated configs pass security validation
     * Validates: Requirements 9.2, 9.3, 9.4
     */
    it('should generate configs that pass security validation', () => {
      // Feature: llm-provider-implementation, Property 10: Docker Config Security Constraints
      fc.assert(
        fc.property(
          validDockerConfig,
          (config) => {
            // Skip if nonRootUser is explicitly false
            if (config.nonRootUser === false) {
              return true;
            }
            
            const dockerfile = generateDockerfile(config as DockerConfig);
            const compose = generateDockerCompose(config as DockerConfig);
            
            const dockerValidation = validateDockerSecurity(dockerfile);
            const composeValidation = validateComposeSecurityConfig(compose);
            
            // Generated configs should be valid (no critical issues)
            expect(dockerValidation.valid).toBe(true);
            expect(composeValidation.valid).toBe(true);
            
            // Score should be reasonable
            expect(dockerValidation.score).toBeGreaterThanOrEqual(70);
            expect(composeValidation.score).toBeGreaterThanOrEqual(70);
            
            return true;
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property 10.9: Dockerfile uses multi-stage build
     * Validates: Security best practice
     */
    it('should use multi-stage build for smaller images', () => {
      // Feature: llm-provider-implementation, Property 10: Docker Config Security Constraints
      fc.assert(
        fc.property(
          validProjectName,
          (projectName) => {
            const dockerfile = generateDockerfile({ projectName });
            
            // Should have multiple FROM statements
            const fromCount = (dockerfile.match(/^FROM /gm) || []).length;
            expect(fromCount).toBeGreaterThanOrEqual(2);
            
            // Should have AS builder and AS production
            expect(dockerfile).toContain('AS builder');
            expect(dockerfile).toContain('AS production');
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property 10.10: Dockerfile cleans npm cache
     * Validates: Security best practice (smaller attack surface)
     */
    it('should clean npm cache to reduce image size', () => {
      // Feature: llm-provider-implementation, Property 10: Docker Config Security Constraints
      fc.assert(
        fc.property(
          validProjectName,
          (projectName) => {
            const dockerfile = generateDockerfile({ projectName });
            
            // Should clean npm cache
            expect(dockerfile).toContain('npm cache clean');
          }
        ),
        { numRuns: 50 }
      );
    });
  });
});
