import { Routes } from '@angular/router';
import { ExchangeNewsComponent } from './exchange-news/exchange-news.component';
import { LiveQuotesComponent } from './live-quotes/live-quotes.component';

export const TRADING_ROUTES: Routes = [
  { path: 'live-quotes', component: LiveQuotesComponent, data: { permission: 'trading.live-quotes', title: 'Live Quotes' } },
  { path: 'exchange-news', component: ExchangeNewsComponent, data: { permission: 'trading.exchange-news', title: 'Exchange News' } },
];
