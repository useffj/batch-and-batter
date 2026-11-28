# Local weekly preorder preview

This preview uses the real candidate capacity repository against **DynamoDB Local**, with a fixed synthetic clock, sample Products and simulated provider evidence. It never calls Stripe or AWS. It is not an authenticated application or a release candidate. Both the preview and transaction test hardcode a loopback database endpoint, disposable local table names and invalid-for-AWS credentials, with middleware rejecting non-loopback requests.

Prerequisites: repository Node/npm baseline; backend and web dependencies; official DynamoDB Local and Java 17+. Download instructions: https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/DynamoDBLocal.DownloadingAndRunning.html . Verify the download checksum. No AWS login is needed.

1. Start DynamoDB Local in its extracted directory:

   ```sh
   java -Djava.library.path=./DynamoDBLocal_lib -jar DynamoDBLocal.jar -inMemory -sharedDb -port 18765
   ```

2. Build candidate TypeScript from the repository root:

   ```sh
   backend/node_modules/.bin/tsc --project backend/tsconfig.json
   node backend/scripts/test-preorder-local.mjs
   node web/scripts/preview-weekly-preorder.mjs
   ```

3. Open http://127.0.0.1:4176 . Use the top preview controls to switch between Storefront and Bakery dashboard or to seed a new sample ordering state. Changing a scenario creates a new synthetic menu and clears the preview bag. The simulated clock is Tuesday, December 1, 2026. All prices, ingredients, pickup times and tax values are examples, not approved business settings.

4. Add cookies, open the bag, select a pickup day and enter fictional contact information. “Start synthetic payment” acquires capacity through a real local transaction. “Simulate paid order” moves that commitment into the production report. No card is requested, no charge occurs and no email is sent.

5. Use Ctrl-C to stop the preview. It deletes its two uniquely named local tables. Stop DynamoDB Local too; its in-memory data then disappears. The test suite cleans up its own separate tables, including after assertion failures.

`cookies.png` is an AI-generated design illustration. It is outside `web/public` and outside the Next release build. The other Product cards deliberately identify missing real photography. Before launch, use verified photographs attached to actual shared Product identities.

Functional here: bag persistence; admission; synthetic paid/canceled payment; aggregate capacity; manual pause; production quantities; CSV; responsive storefront and overview. The Products, Weekly Menu and Orders sections identify retained or pending integrations. Publishing, real photography delivery, confirmation email, guest order management and “mark collected” are not completed by this preview.

All scenario controls, synthetic provider outcomes, sample fixtures and database setup/cleanup must remain outside hosted artifacts. They are deliberately absent from Next route imports, Lambda handlers and infrastructure definitions.
