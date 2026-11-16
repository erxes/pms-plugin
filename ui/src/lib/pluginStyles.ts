import { addPluginStyles } from 'erxes-ui';
import { PLUGIN } from '../orpc.ts';
import css from '../styles.css?inline';

let added = false;

export const addPmsStyles = () => {
  if (added) return;

  added = true;
  addPluginStyles(PLUGIN, css);
};
