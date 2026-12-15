import { Component } from '@angular/core';
import { ChatPanel } from './chat/chat-panel';
import { OrdersPanel } from './orders/orders-panel';
import { ProductsPanel } from './products/products-panel';

@Component({
  selector: 'app-root',
  imports: [ChatPanel, OrdersPanel, ProductsPanel],
  template: `
    <header>
      <div class="container">
        <h1>⚙️ Admin Control Panel</h1>
        <nav><a href="/">View Store</a></nav>
      </div>
    </header>
    <main class="container">
      <app-orders-panel class="section" />
      <app-products-panel class="section" />
      <app-chat-panel class="section" />
    </main>
  `,
  styleUrl: './app.css',
})
export class App {}
