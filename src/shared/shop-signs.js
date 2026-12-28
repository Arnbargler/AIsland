// Each sign occupies a horizontal strip of the same padded atlas tile.
// The first row is at the top of the PNG.
export const SHOP_SIGNS=Object.freeze({
  bakery:Object.freeze({row:0,text:'BAKERY',aspect:3.50/.60}),
  willow:Object.freeze({row:1,text:'WILLOW FOODS',aspect:4.10/.57}),
  roast:Object.freeze({row:2,text:'ROAST KING',aspect:6.25/.64}),
  roastEmblem:Object.freeze({row:3,text:'',aspect:1.32/1.33,emblem:true}),
  quick:Object.freeze({row:4,text:'QUICK MART',aspect:6.4/.49}),
  maple:Object.freeze({row:5,text:'MAPLE TABLE',aspect:4.03/.57}),
  mapleEmblem:Object.freeze({row:6,text:'',aspect:.68/.61,emblem:'maple'}),
  burger:Object.freeze({row:7,text:'BURGER WORLD',aspect:6.32/.92})
});
export const SIGN_ROWS=8;
