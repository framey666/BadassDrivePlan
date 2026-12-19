import type { Row } from '../synth/generate';
import type { Prediction } from './nb';

/** What a model may see when predicting: everything except the outcome. */
export type Features = Omit<Row, 'birds_flushed' | 'birds_shot'>;

export interface Model {
  name: string;
  predict(x: Features): Prediction;
}
