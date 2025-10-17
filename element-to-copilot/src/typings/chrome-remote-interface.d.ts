import { EventEmitter } from 'events';

declare module 'chrome-remote-interface' {
  export interface TargetInfo {
    id: string;
    type: string;
    title: string;
    url: string;
    attached?: boolean;
    description?: string;
  }

  export interface Options {
    host?: string;
    port?: number;
    target?: TargetInfo | string | ((targets: TargetInfo[]) => Promise<TargetInfo | string> | TargetInfo | string);
  }

  export interface Client extends EventEmitter {
    DOM: Record<string, any>;
    CSS: Record<string, any>;
    Overlay: Record<string, any>;
    Runtime: Record<string, any>;
    Page: Record<string, any>;
    Target: Record<string, any>;
    close(): Promise<void>;
  }

  export interface ListOptions {
    host?: string;
    port?: number;
  }

  export type ClientFactory = (options?: Options) => Promise<Client>;

  export interface ChromeRemoteInterface extends ClientFactory {
    List(options?: ListOptions): Promise<TargetInfo[]>;
    New(options?: ListOptions & { url?: string }): Promise<TargetInfo>;
    Close(options: ListOptions & { id: string }): Promise<void>;
    Activate(options: ListOptions & { id: string }): Promise<void>;
    Protocol(options?: ListOptions): Promise<Record<string, unknown>>;
    Version(options?: ListOptions): Promise<Record<string, unknown>>;
  }

  const CDP: ChromeRemoteInterface;
  export = CDP;
}
