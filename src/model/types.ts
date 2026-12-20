import type { Row } from '../synth/generate';
import type { Prediction } from './nb';

/** What a model may see when predicting: everything except the outcome,
 *  plus history derived from earlier days of the same season. */
export type Features = Omit<Row, 'birds_flushed' | 'birds_shot'> & { cum_shot_before?: number };

export interface Model {
  name: string;
  /** True if predictions depend on the time slot (so drive order matters). */
  timeAware?: boolean;
  predict(x: Features): Prediction;
}
