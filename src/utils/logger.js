import consola from 'consola';

export const logger = consola.withTag('scribedeploy');

export function setLogLevel(level) {
  consola.level = level;
}
