/**
 * Auto-select backend:
 * - Node environment → node:vm backend (realms/node.js)
 * - Browser environment → iframe backend (realms/iframe.js)
 */

export async function createRealm(options) {
    const isNode = typeof process !== 'undefined' &&
        process.versions && process.versions.node;
    if (isNode) {
        const {createNodeRealm} = await import('./node.js');
        return createNodeRealm(options);
    }
    const {createIframeRealm} = await import('./iframe.js');
    return createIframeRealm(options);
}
