/**
 * True in the containers of compose.yaml, which publishes their port on this computer only. The flag is
 * set there and not in the image, so that a container published otherwise keeps every check of the relay.
 */
export const isInDocker = (): boolean => process.env.MOBLER_DOCKER === '1'
