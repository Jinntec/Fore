import { Fore } from './fore.js';
import { relevantCopy } from './model/relevance.js';

export class Relevance {
  static handleRelevance(boundElement) {
    const modelItem = boundElement.getModelItem();

    if (modelItem && modelItem.relevant) {
      boundElement.removeAttribute('nonrelevant');
      boundElement.setAttribute('relevant', '');
      Fore.dispatch(this, 'relevant', {});
    } else {
      boundElement.removeAttribute('relevant');
      boundElement.setAttribute('nonrelevant', '');
      Fore.dispatch(this, 'nonrelevant', {});
    }
  }

  /**
   * The relevant part of the data a submission sends, see `relevantCopy()`.
   *
   * @param {import('./fx-submission.js').FxSubmission} element
   * @param {string} type the type of the instance
   * @returns {Node|null} null if nothing is relevant
   */
  static selectRelevant(element, type) {
    switch (type) {
      case 'html':
      case 'xml':
        return relevantCopy(element.getModel(), element.nodeset, element.nonrelevant);
      default:
        console.warn(`relevance selection not supported for type:${element.type}`);
        return element.nodeset;
    }
  }
}
