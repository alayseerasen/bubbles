/* Optional ICE/TURN configuration for Bubbles calls.
 * This file is public client-side code. Do NOT put permanent secrets here.
 * Add only short-lived TURN credentials generated for browser sessions.
 * Example shape (replace values with your own temporary credentials):
 * window.BUBBLES_TURN_SERVERS = [{
 *   urls: ["turn:turn.example.net:3478?transport=udp", "turns:turn.example.net:5349?transport=tcp"],
 *   username: "temporary-username",
 *   credential: "temporary-credential"
 * }];
 */
window.BUBBLES_TURN_SERVERS = window.BUBBLES_TURN_SERVERS || [];
