# Batch labels: how to use them

A **batch** is one delivery of a medicine. Every batch has its own code (for
example `L7K2M9QXZ`). Labels with that code are **optional**: use them where you
need to know exactly which batch a box belongs to.

## Receiving stock
1. Open the product, tap **Ajouter**, enter the quantity and the expiry date
   (and, if you want, the manufacturer's lot number).
2. After saving, the app asks "Print the labels for this batch?". Tap **Imprimer**.
3. Choose the number of labels (it starts at the quantity received) and print.
4. Stick one label on each box.

A new product created with a first quantity does the same.

## Reprinting
Open the product, find the batch in **Lots**, tap the printer icon.

## Selling
- Scan the **product barcode** (or search by name): the app sells from the batch
  that expires first, as before.
- Scan the **label** (or type its code in the search box): the sale takes units
  from that exact batch. If an earlier-expiring batch still has stock, a yellow
  warning is shown on the line; the sale is still allowed.
- An expired batch cannot be sold.

## Removing stock (Déstocker)
Pick a batch with the chips, scan its label, or type its code in **Code du lot**.
Leave it on **Auto** to remove from the earliest-expiring batch.

## Typing a code
Everywhere a code is scanned it can also be typed: the field at the top of the
scanner, the **Code du lot** field in Déstocker, or the search box on the sale
screen. Case does not matter.

## Printing
Labels are 50 x 30 mm (`LABEL_MM` in `tools/labels.js`). The app prints through
the system print dialog: choose your thermal printer and the 50 x 30 mm paper
size there. Printing straight to a Bluetooth/USB label printer is not done yet:
it needs the printer model.

## After updating the app
`expo-print` is a native module: rebuild the dev build (`npx expo run:android`)
before trying to print.
