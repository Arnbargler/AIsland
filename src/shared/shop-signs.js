// Each sign occupies a horizontal strip of the same padded atlas tile.
// The first row is at the top of the PNG.
export const SHOP_SIGNS=Object.freeze({
  bakery:Object.freeze({row:0,text:'BAKERY',aspect:3.50/.60}),
  willow:Object.freeze({row:1,text:'WILLOW FOODS',aspect:4.10/.57})
});
export const SIGN_ROWS=Object.keys(SHOP_SIGNS).length;
