import { Component } from '@angular/core';
import { ChatPanel } from './chat/components/chat-panel/chat-panel.component';
import { OrdersPanel } from './orders/components/orders-panel/orders-panel.component';
import { ProductsPanel } from './products/components/products-panel/products-panel.component';

/** The admin page: recent orders, products, and the chat with the store assistant. */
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
  styleUrl: './app.component.css',
})
export class App {}
