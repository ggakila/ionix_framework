import { v4 as uuidv4 } from 'uuid';
import { Logger } from '../types/tool';
import {
  PaymentProvider,
  PaymentProviderConfig,
  PaymentRequest,
  PaymentResult,
  PaymentStatus,
  RefundRequest,
  RefundResult,
  RefundStatus,
  WebhookResult,
  PaymentMethod,
} from '../types/payment';

export class PaymentError extends Error {
  readonly code: string;
  readonly details?: unknown;

  constructor(message: string, code: string, details?: unknown) {
    super(message);
    this.name = 'PaymentError';
    this.code = code;
    this.details = details;
  }
}

export abstract class BasePaymentProvider implements PaymentProvider {
  abstract readonly name: string;
  abstract readonly version: string;
  
  protected config!: PaymentProviderConfig;
  protected logger: Logger;
  protected initialized = false;

  constructor(logger: Logger) {
    this.logger = logger;
  }

  abstract processPayment(request: PaymentRequest): Promise<PaymentResult>;
  abstract refundPayment(request: RefundRequest): Promise<RefundResult>;
  abstract getPaymentStatus(paymentId: string): Promise<PaymentStatus>;
  abstract validateWebhook(payload: unknown, signature: string): Promise<boolean>;
  abstract processWebhook(payload: unknown): Promise<WebhookResult>;
  abstract getSupportedCurrencies(): string[];
  abstract getSupportedPaymentMethods(): PaymentMethod[];
  abstract getWebhookEvents(): string[];

  async initialize(config: PaymentProviderConfig): Promise<void> {
    this.config = config;
    this.initialized = true;
    this.logger.info(`Payment provider initialized: ${this.name}`);
  }

  async healthCheck(): Promise<boolean> {
    return this.initialized;
  }

  protected generateIdempotencyKey(): string {
    return uuidv4();
  }

  protected formatAmount(amount: number, currency: string): number {
    const zeroDecimalCurrencies = ['JPY', 'KRW', 'VND'];
    if (zeroDecimalCurrencies.includes(currency.toUpperCase())) {
      return Math.round(amount);
    }
    return Math.round(amount * 100);
  }

  protected parseAmount(amount: number, currency: string): number {
    const zeroDecimalCurrencies = ['JPY', 'KRW', 'VND'];
    if (zeroDecimalCurrencies.includes(currency.toUpperCase())) {
      return amount;
    }
    return amount / 100;
  }
}

export abstract class GenericAPIPaymentProvider extends BasePaymentProvider {
  protected baseUrl = '';

  protected async apiRequest<T>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    endpoint: string,
    data?: unknown,
    headers?: Record<string, string>
  ): Promise<T> {
    const url = `${this.baseUrl}${endpoint}`;
    
    const authHeaders = await this.getAuthHeaders();
    const requestHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      ...authHeaders,
      ...headers,
    };

    const options: RequestInit = {
      method,
      headers: requestHeaders,
    };

    if (data && ['POST', 'PUT'].includes(method)) {
      options.body = JSON.stringify(data);
    }

    this.logger.debug(`Payment API: ${method} ${endpoint}`, { 
      provider: this.name 
    });

    const response = await fetch(url, options);
    const responseData = await response.json();

    if (!response.ok) {
      this.logger.error(`Payment API error: ${response.status}`, new Error(JSON.stringify(responseData)));
      throw new PaymentError(
        `API error: ${response.status}`,
        'API_ERROR',
        responseData
      );
    }

    return responseData as T;
  }

  protected abstract getAuthHeaders(): Promise<Record<string, string>>;
}

export class StripeProvider extends GenericAPIPaymentProvider {
  readonly name = 'stripe';
  readonly version = '1.0.0';

  async initialize(config: PaymentProviderConfig): Promise<void> {
    await super.initialize(config);
    this.baseUrl = 'https://api.stripe.com/v1';
    
    if (!config.credentials.apiKey) {
      throw new PaymentError('Stripe API key is required', 'CONFIG_ERROR');
    }
  }

  protected async getAuthHeaders(): Promise<Record<string, string>> {
    return {
      'Authorization': `Bearer ${this.config.credentials.apiKey}`,
    };
  }

  getSupportedCurrencies(): string[] {
    return ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY'];
  }

  getSupportedPaymentMethods(): PaymentMethod[] {
    return [
      { type: 'card', provider: 'stripe' },
      { type: 'bank_transfer', provider: 'stripe' },
    ];
  }

  getWebhookEvents(): string[] {
    return [
      'payment_intent.succeeded',
      'payment_intent.payment_failed',
      'charge.refunded',
    ];
  }

  async processPayment(request: PaymentRequest): Promise<PaymentResult> {
    const data = {
      amount: this.formatAmount(request.amount, request.currency),
      currency: request.currency.toLowerCase(),
      description: request.description,
      metadata: request.metadata,
      payment_method_types: ['card'],
    };

    const response = await this.apiRequest<Record<string, unknown>>('POST', '/payment_intents', data);
    
    return {
      success: response.status === 'succeeded' || response.status === 'requires_action',
      paymentId: response.id as string,
      status: this.mapStatus(response.status as string),
      providerResponse: response,
    };
  }

  async getPaymentStatus(paymentId: string): Promise<PaymentStatus> {
    const response = await this.apiRequest<Record<string, unknown>>('GET', `/payment_intents/${paymentId}`);
    return this.mapStatus(response.status as string);
  }

  async refundPayment(request: RefundRequest): Promise<RefundResult> {
    const data = {
      payment_intent: request.paymentId,
      amount: request.amount ? this.formatAmount(request.amount, 'USD') : undefined,
      reason: request.reason,
    };

    const response = await this.apiRequest<Record<string, unknown>>('POST', '/refunds', data);

    return {
      success: response.status === 'succeeded',
      refundId: response.id as string,
      amount: this.parseAmount(response.amount as number, 'USD'),
      status: response.status === 'succeeded' ? 'completed' : 'pending',
    };
  }

  async validateWebhook(payload: unknown, signature: string): Promise<boolean> {
    // In production, verify signature using Stripe's webhook secret
    return !!signature && !!this.config.credentials.webhookSecret;
  }

  async processWebhook(payload: unknown): Promise<WebhookResult> {
    const data = payload as Record<string, unknown>;
    const eventType = data.type as string;
    const eventData = data.data as Record<string, unknown>;
    const object = eventData?.object as Record<string, unknown>;

    return {
      processed: true,
      paymentId: object?.id as string,
      event: eventType,
      data: object,
    };
  }

  private mapStatus(stripeStatus: string): PaymentStatus {
    const statusMap: Record<string, PaymentStatus> = {
      'requires_payment_method': 'pending',
      'requires_confirmation': 'pending',
      'requires_action': 'pending',
      'processing': 'processing',
      'requires_capture': 'processing',
      'succeeded': 'completed',
      'canceled': 'cancelled',
    };
    return statusMap[stripeStatus] || 'failed';
  }
}

export class PayPalProvider extends GenericAPIPaymentProvider {
  readonly name = 'paypal';
  readonly version = '1.0.0';
  private accessToken?: string;
  private tokenExpiry?: Date;

  async initialize(config: PaymentProviderConfig): Promise<void> {
    await super.initialize(config);
    this.baseUrl = config.environment === 'sandbox'
      ? 'https://api-m.sandbox.paypal.com'
      : 'https://api-m.paypal.com';
    
    if (!config.credentials.clientId || !config.credentials.clientSecret) {
      throw new PaymentError('PayPal client ID and secret are required', 'CONFIG_ERROR');
    }
    
    await this.refreshToken();
  }

  private async refreshToken(): Promise<void> {
    const credentials = Buffer.from(
      `${this.config.credentials.clientId}:${this.config.credentials.clientSecret}`
    ).toString('base64');
    
    const response = await fetch(`${this.baseUrl}/v1/oauth2/token`, {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${credentials}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    });

    const data = await response.json() as Record<string, unknown>;
    this.accessToken = data.access_token as string;
    this.tokenExpiry = new Date(Date.now() + (data.expires_in as number) * 1000);
  }

  protected async getAuthHeaders(): Promise<Record<string, string>> {
    if (!this.accessToken || (this.tokenExpiry && this.tokenExpiry < new Date())) {
      await this.refreshToken();
    }
    return {
      'Authorization': `Bearer ${this.accessToken}`,
    };
  }

  getSupportedCurrencies(): string[] {
    return ['USD', 'EUR', 'GBP', 'CAD', 'AUD'];
  }

  getSupportedPaymentMethods(): PaymentMethod[] {
    return [
      { type: 'card', provider: 'paypal' },
      { type: 'digital_wallet', provider: 'paypal' },
    ];
  }

  getWebhookEvents(): string[] {
    return [
      'PAYMENT.CAPTURE.COMPLETED',
      'PAYMENT.CAPTURE.DENIED',
      'PAYMENT.CAPTURE.REFUNDED',
    ];
  }

  async processPayment(request: PaymentRequest): Promise<PaymentResult> {
    const data = {
      intent: 'CAPTURE',
      purchase_units: [{
        amount: {
          currency_code: request.currency.toUpperCase(),
          value: request.amount.toFixed(2),
        },
        description: request.description,
        custom_id: request.metadata?.orderId,
      }],
    };

    const response = await this.apiRequest<Record<string, unknown>>('POST', '/v2/checkout/orders', data);
    
    return {
      success: response.status === 'COMPLETED' || response.status === 'CREATED',
      paymentId: response.id as string,
      status: this.mapStatus(response.status as string),
      providerResponse: response,
    };
  }

  async getPaymentStatus(paymentId: string): Promise<PaymentStatus> {
    const response = await this.apiRequest<Record<string, unknown>>('GET', `/v2/checkout/orders/${paymentId}`);
    return this.mapStatus(response.status as string);
  }

  async refundPayment(request: RefundRequest): Promise<RefundResult> {
    const data = request.amount ? {
      amount: {
        value: request.amount.toFixed(2),
        currency_code: 'USD',
      },
      note_to_payer: request.reason,
    } : {};

    const response = await this.apiRequest<Record<string, unknown>>(
      'POST',
      `/v2/payments/captures/${request.paymentId}/refund`,
      data
    );

    return {
      success: response.status === 'COMPLETED',
      refundId: response.id as string,
      amount: request.amount || 0,
      status: response.status === 'COMPLETED' ? 'completed' : 'pending',
    };
  }

  async validateWebhook(payload: unknown, signature: string): Promise<boolean> {
    return !!signature;
  }

  async processWebhook(payload: unknown): Promise<WebhookResult> {
    const data = payload as Record<string, unknown>;
    const resource = data.resource as Record<string, unknown>;

    return {
      processed: true,
      paymentId: resource?.id as string,
      event: data.event_type as string,
      data: resource,
    };
  }

  private mapStatus(paypalStatus: string): PaymentStatus {
    const statusMap: Record<string, PaymentStatus> = {
      'CREATED': 'pending',
      'SAVED': 'pending',
      'APPROVED': 'processing',
      'VOIDED': 'cancelled',
      'COMPLETED': 'completed',
      'PAYER_ACTION_REQUIRED': 'pending',
    };
    return statusMap[paypalStatus] || 'failed';
  }
}

export class MPesaProvider extends GenericAPIPaymentProvider {
  readonly name = 'mpesa';
  readonly version = '1.0.0';
  private accessToken?: string;
  private tokenExpiry?: Date;

  async initialize(config: PaymentProviderConfig): Promise<void> {
    await super.initialize(config);
    this.baseUrl = config.environment === 'sandbox'
      ? 'https://sandbox.safaricom.co.ke'
      : 'https://api.safaricom.co.ke';
    
    if (!config.credentials.consumerKey || !config.credentials.consumerSecret) {
      throw new PaymentError('M-Pesa consumer key and secret are required', 'CONFIG_ERROR');
    }
    if (!config.credentials.shortcode || !config.credentials.passkey) {
      throw new PaymentError('M-Pesa short code and pass key are required', 'CONFIG_ERROR');
    }
    
    await this.refreshToken();
  }

  private async refreshToken(): Promise<void> {
    const credentials = Buffer.from(
      `${this.config.credentials.consumerKey}:${this.config.credentials.consumerSecret}`
    ).toString('base64');
    
    const response = await fetch(`${this.baseUrl}/oauth/v1/generate?grant_type=client_credentials`, {
      method: 'GET',
      headers: {
        'Authorization': `Basic ${credentials}`,
      },
    });

    const data = await response.json() as Record<string, unknown>;
    this.accessToken = data.access_token as string;
    this.tokenExpiry = new Date(Date.now() + 3600 * 1000);
  }

  protected async getAuthHeaders(): Promise<Record<string, string>> {
    if (!this.accessToken || (this.tokenExpiry && this.tokenExpiry < new Date())) {
      await this.refreshToken();
    }
    return {
      'Authorization': `Bearer ${this.accessToken}`,
    };
  }

  getSupportedCurrencies(): string[] {
    return ['KES'];
  }

  getSupportedPaymentMethods(): PaymentMethod[] {
    return [
      { type: 'mobile_money', provider: 'mpesa' },
    ];
  }

  getWebhookEvents(): string[] {
    return ['stkCallback'];
  }

  async processPayment(request: PaymentRequest): Promise<PaymentResult> {
    const phoneNumber = request.metadata?.phoneNumber as string;
    if (!phoneNumber) {
      throw new PaymentError('Phone number is required for M-Pesa', 'VALIDATION_ERROR');
    }

    const timestamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
    const shortcode = this.config.credentials.shortcode as string;
    const passkey = this.config.credentials.passkey as string;
    const password = Buffer.from(`${shortcode}${passkey}${timestamp}`).toString('base64');

    const data = {
      BusinessShortCode: shortcode,
      Password: password,
      Timestamp: timestamp,
      TransactionType: 'CustomerPayBillOnline',
      Amount: Math.round(request.amount),
      PartyA: this.formatPhoneNumber(phoneNumber),
      PartyB: shortcode,
      PhoneNumber: this.formatPhoneNumber(phoneNumber),
      CallBackURL: request.callbackUrl || this.config.callbackUrl,
      AccountReference: request.metadata?.accountReference || 'Payment',
      TransactionDesc: request.description || 'Payment',
    };

    const response = await this.apiRequest<Record<string, unknown>>('POST', '/mpesa/stkpush/v1/processrequest', data);
    const success = response.ResponseCode === '0';
    
    return {
      success,
      paymentId: response.CheckoutRequestID as string,
      status: success ? 'pending' : 'failed',
      providerResponse: response,
      error: success ? undefined : response.ResponseDescription as string,
    };
  }

  async getPaymentStatus(paymentId: string): Promise<PaymentStatus> {
    const timestamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
    const shortcode = this.config.credentials.shortcode as string;
    const passkey = this.config.credentials.passkey as string;
    const password = Buffer.from(`${shortcode}${passkey}${timestamp}`).toString('base64');

    const response = await this.apiRequest<Record<string, unknown>>('POST', '/mpesa/stkpushquery/v1/query', {
      BusinessShortCode: shortcode,
      Password: password,
      Timestamp: timestamp,
      CheckoutRequestID: paymentId,
    });

    return this.mapStatus(response.ResultCode as string);
  }

  async refundPayment(request: RefundRequest): Promise<RefundResult> {
    throw new PaymentError('M-Pesa refunds require B2C API configuration', 'NOT_IMPLEMENTED');
  }

  async validateWebhook(payload: unknown, signature: string): Promise<boolean> {
    // M-Pesa doesn't use signature validation in the same way
    const data = payload as Record<string, unknown>;
    return !!(data.Body as Record<string, unknown>)?.stkCallback;
  }

  async processWebhook(payload: unknown): Promise<WebhookResult> {
    const data = payload as Record<string, unknown>;
    const body = data.Body as Record<string, unknown>;
    const callback = body?.stkCallback as Record<string, unknown>;

    if (!callback) {
      return { processed: false, event: 'unknown' };
    }

    return {
      processed: true,
      paymentId: callback.CheckoutRequestID as string,
      event: 'stkCallback',
      data: callback,
    };
  }

  private formatPhoneNumber(phone: string): string {
    let formatted = phone.replace(/\D/g, '');
    if (formatted.startsWith('0')) {
      formatted = '254' + formatted.slice(1);
    } else if (!formatted.startsWith('254')) {
      formatted = '254' + formatted;
    }
    return formatted;
  }

  private mapStatus(resultCode: string): PaymentStatus {
    if (resultCode === '0') return 'completed';
    if (resultCode === '1032') return 'cancelled';
    return 'failed';
  }
}

export class PaymentProviderRegistry {
  private providers: Map<string, PaymentProvider> = new Map();
  private logger: Logger;

  constructor(logger: Logger) {
    this.logger = logger;
  }

  async register(provider: PaymentProvider, config: PaymentProviderConfig): Promise<void> {
    await provider.initialize(config);
    this.providers.set(provider.name, provider);
    this.logger.info(`Payment provider registered: ${provider.name}`);
  }

  get(name: string): PaymentProvider | undefined {
    return this.providers.get(name);
  }

  list(): string[] {
    return Array.from(this.providers.keys());
  }

  findByMethod(methodType: PaymentMethod['type']): PaymentProvider[] {
    return Array.from(this.providers.values())
      .filter(p => p.getSupportedPaymentMethods().some(m => m.type === methodType));
  }

  unregister(name: string): boolean {
    return this.providers.delete(name);
  }
}

export function createPaymentProvider(type: string, logger: Logger): PaymentProvider {
  switch (type.toLowerCase()) {
    case 'stripe':
      return new StripeProvider(logger);
    case 'paypal':
      return new PayPalProvider(logger);
    case 'mpesa':
      return new MPesaProvider(logger);
    default:
      throw new PaymentError(`Unknown payment provider: ${type}`, 'CONFIG_ERROR');
  }
}
