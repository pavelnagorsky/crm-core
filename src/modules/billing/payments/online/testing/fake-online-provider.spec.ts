import { describeOnlineProvider } from './describe-online-provider.js';
import { FakeOnlineProvider } from './fake-online-provider.js';

describeOnlineProvider('fake', () => new FakeOnlineProvider());
