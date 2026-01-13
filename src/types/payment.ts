export interface PaymentProvider {
  name: string;
  version: string;
  
  // Core payment operations
  processPayment(request: PaymentRequest): Promise<PaymentResult>;
  refundPayment(refundRequest: RefundRequest): Promise<RefundResult>;
  getPaymentStatus(paymentId: string): Promise<PaymentStatus>;
  
  // Webhook handling
  validateWebhook(payload: unknown, signature: string): Promise<boolean>;
  processWebhook(payload: unknown): Promise<WebhookResult>;
  
  // Provider capabilities
  getSupportedCurrencies(): string[];
  getSupportedPaymentMethods(): PaymentMethod[];
  getWebhookEvents(): string[];
  
  // Configuration
  initialize(config: PaymentProviderConfig): Promise<void>;
  healthCheck(): Promise<boolean>;
}

export interface PaymentRequest {
  amount: number;
  currency: string;
  paymentMethod: PaymentMethod;
  customer?: CustomerInfo;
  metadata?: Record<string, unknown>;
  callbackUrl?: string;
  description?: string;
}

export interface PaymentResult {
  success: boolean;
  paymentId: string;
  status: PaymentStatus;
  providerResponse?: unknown;
  redirectUrl?: string;
  qrCode?: string;
  instructions?: string;
  error?: string;
}

export interface RefundRequest {
  paymentId: string;
  amount?: number; // Partial refund if specified
  reason?: string;
  metadata?: Record<string, unknown>;
}

export interface RefundResult {
  success: boolean;
  refundId: string;
  amount: number;
  status: RefundStatus;
  error?: string;
}

export type PaymentStatus = 'pending' | 'processing' | 'completed' | 'failed' | 'cancelled' | 'refunded';
export type RefundStatus = 'pending' | 'completed' | 'failed';

export interface PaymentMethod {
  type: 'card' | 'mobile_money' | 'bank_transfer' | 'digital_wallet' | 'crypto' | 'custom';
  provider: string;
  details?: Record<string, unknown>;
}

export interface CustomerInfo {
  id?: string;
  email?: string;
  phone?: string;
  name?: string;
  address?: Address;
}

export interface Address {
  street?: string;
  city?: string;
  state?: string;
  country: string;
  postalCode?: string;
}

export interface WebhookResult {
  processed: boolean;
  paymentId?: string;
  event: string;
  data?: unknown;
}

export interface PaymentProviderConfig {
  name: string;
  credentials: Record<string, unknown>;
  environment?: string;
  webhookUrl?: string;
  callbackUrl?: string;
  metadata?: Record<string, unknown>;
}

// HTTP Client for API-based payment providers
export interface HttpClient {
  get(url: string, headers?: Record<string, string>): Promise<unknown>;
  post(url: string, data: unknown, headers?: Record<string, string>): Promise<unknown>;
  put(url: string, data: unknown, headers?: Record<string, string>): Promise<unknown>;
  delete(url: string, headers?: Record<string, string>): Promise<unknown>;
}

export interface AuthHeaders {
  [key: string]: string;
}

// Generic API-based payment provider base class
export interface GenericAPIPaymentProvider extends PaymentProvider {
  httpClient: HttpClient;
  endpoints: {
    payment: string;
    refund: string;
    status: string;
    webhook?: string;
  };
  
  // Request/response transformers
  transformPaymentRequest(request: PaymentRequest): unknown;
  transformPaymentResponse(response: unknown): PaymentResult;
  transformRefundRequest(request: RefundRequest): unknown;
  transformRefundResponse(response: unknown): RefundResult;
  
  // Authentication handler
  authenticate(): Promise<AuthHeaders>;
}

// M-Pesa specific types
export interface MPesaPaymentMethod extends PaymentMethod {
  type: 'mobile_money';
  provider: 'mpesa';
  details: {
    phoneNumber: string;
    accountReference?: string;
    transactionDesc?: string;
  };
}

export interface MPesaConfig extends PaymentProviderConfig {
  name: 'mpesa';
  credentials: {
    consumerKey: string;
    consumerSecret: string;
    shortcode: string;
    passkey: string;
  };
  environment: 'sandbox' | 'production';
  webhookUrl: string;
  callbackUrl: string;
}