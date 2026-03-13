import { create } from 'zustand';

type MessageHandler = (message: string) => void;
type ConnectionStatus = 'connecting' | 'connected' | 'disconnected' | 'error';

interface WebSocketState {
  status: ConnectionStatus;
  connect: (url: string) => void;
  disconnect: () => void;
  sendMessage: (message: string) => void;
  addMessageHandler: (handler: MessageHandler) => void;
  removeMessageHandler: (handler: MessageHandler) => void;
}

class WebSocketService {
  private socket: WebSocket | null = null;
  private url: string = 'ws://localhost:18793/ws';
  private messageHandlers: Set<MessageHandler> = new Set();
  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectInterval: number = 3000;
  private maxReconnectAttempts: number = 10;
  private reconnectAttempts: number = 0;
  private statusListeners: Set<(status: ConnectionStatus) => void> = new Set();
  private _status: ConnectionStatus = 'disconnected';

  constructor() {
    this.connect = this.connect.bind(this);
    this.disconnect = this.disconnect.bind(this);
    this.sendMessage = this.sendMessage.bind(this);
    this.handleOpen = this.handleOpen.bind(this);
    this.handleClose = this.handleClose.bind(this);
    this.handleError = this.handleError.bind(this);
    this.handleMessage = this.handleMessage.bind(this);
  }

  get status() {
    return this._status;
  }

  set status(newStatus: ConnectionStatus) {
    if (this._status !== newStatus) {
      this._status = newStatus;
      this.statusListeners.forEach(listener => listener(newStatus));
    }
  }

  addStatusListener(listener: (status: ConnectionStatus) => void) {
    this.statusListeners.add(listener);
    // Immediately notify of current status
    listener(this._status);
    return () => {
        this.statusListeners.delete(listener);
    };
  }

  connect(url?: string) {
    if (url) this.url = url;

    if (this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.status = 'connecting';
    console.log(`Connecting to WebSocket at ${this.url}...`);

    try {
      this.socket = new WebSocket(this.url);
      this.socket.onopen = this.handleOpen;
      this.socket.onclose = this.handleClose;
      this.socket.onerror = this.handleError;
      this.socket.onmessage = this.handleMessage;
    } catch (error) {
      console.error('WebSocket connection error:', error);
      this.handleClose({ code: 1006, reason: 'Connection failed', wasClean: false } as CloseEvent);
    }
  }

  disconnect() {
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.status = 'disconnected';
  }

  sendMessage(message: string) {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(message);
    } else {
      console.warn('WebSocket is not connected. Message not sent:', message);
      // Could throw error or queue here
    }
  }

  addMessageHandler(handler: MessageHandler) {
    this.messageHandlers.add(handler);
    return () => {
        this.messageHandlers.delete(handler);
    };
  }

  removeMessageHandler(handler: MessageHandler) {
    this.messageHandlers.delete(handler);
  }

  private handleOpen(event: Event) {
    console.log('WebSocket connected');
    this.status = 'connected';
    this.reconnectAttempts = 0;
  }

  private handleClose(event: CloseEvent) {
    console.log('WebSocket disconnected', event.code, event.reason);
    this.status = 'disconnected';
    this.socket = null;
    this.attemptReconnect();
  }

  private handleError(event: Event) {
    console.error('WebSocket error:', event);
    this.status = 'error';
    // onError will usually be followed by onClose
  }

  private handleMessage(event: MessageEvent) {
    const data = event.data;
    this.messageHandlers.forEach(handler => handler(data));
  }

  private attemptReconnect() {
    if (this.reconnectAttempts < this.maxReconnectAttempts) {
      console.log(`Attempting reconnect in ${this.reconnectInterval}ms...`);
      this.reconnectTimer = setTimeout(() => {
        this.reconnectAttempts++;
        this.connect();
      }, this.reconnectInterval);
    } else {
      console.error('Max reconnect attempts reached');
    }
  }
}

export const webSocketService = new WebSocketService();
