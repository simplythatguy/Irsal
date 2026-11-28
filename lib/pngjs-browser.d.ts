declare module 'pngjs/browser.js' {
  export const PNG: {
    sync: {
      read(input: Uint8Array): {
        width: number;
        height: number;
        data: Uint8Array;
      };
      write(input: {
        width: number;
        height: number;
        data: Uint8Array;
      }): Uint8Array;
    };
  };
}
