import type { CatalogFood } from '../types';

export const FOOD_CATALOG: CatalogFood[] = [
  // Breakfast
  { id: 'cat-eggs-large', name: 'Eggs, Large', brand: 'Farmhouse', category: 'breakfast', servingSize: 2, servingUnit: 'Eggs', calories: 140, proteinG: 12, carbsG: 1, fatG: 10, satFatG: 3, sodiumMg: 140, fiberG: 0 },
  { id: 'cat-egg-whites', name: 'Egg Whites, Liquid', brand: 'Generic', category: 'breakfast', servingSize: 3, servingUnit: 'tbsp (46g)', calories: 25, proteinG: 5, carbsG: 0, fatG: 0, satFatG: 0, sodiumMg: 75, fiberG: 0 },
  { id: 'cat-oatmeal-dry', name: 'Oatmeal, Old Fashioned, Dry', brand: 'Quaker', category: 'breakfast', servingSize: 0.5, servingUnit: 'Cup (40g)', calories: 150, proteinG: 5, carbsG: 27, fatG: 3, satFatG: 0.5, sodiumMg: 0, fiberG: 4 },
  { id: 'cat-avocado-toast', name: 'Avocado Toast (Whole Grain)', brand: 'Homemade', category: 'breakfast', servingSize: 1, servingUnit: 'Slice', calories: 220, proteinG: 6, carbsG: 22, fatG: 12, satFatG: 1.8, sodiumMg: 240, fiberG: 7 },
  { id: 'cat-english-muffin', name: 'Whole Wheat English Muffin', brand: "Thomas'", category: 'breakfast', servingSize: 1, servingUnit: 'Muffin', calories: 130, proteinG: 5, carbsG: 25, fatG: 1, satFatG: 0, sodiumMg: 210, fiberG: 3 },
  { id: 'cat-turkey-bacon', name: 'Turkey Bacon', brand: 'Applegate', category: 'breakfast', servingSize: 2, servingUnit: 'Slices', calories: 70, proteinG: 10, carbsG: 0, fatG: 3, satFatG: 1, sodiumMg: 340, fiberG: 0 },
  { id: 'cat-pancakes', name: 'Protein Pancakes', brand: 'Kodiak', category: 'breakfast', servingSize: 2, servingUnit: 'Pancakes', calories: 190, proteinG: 14, carbsG: 30, fatG: 2, satFatG: 0.5, sodiumMg: 380, fiberG: 5 },
  { id: 'cat-granola', name: 'Honey Oat Granola', brand: 'Bear Naked', category: 'breakfast', servingSize: 0.25, servingUnit: 'Cup (30g)', calories: 140, proteinG: 3, carbsG: 20, fatG: 5, satFatG: 1, sodiumMg: 45, fiberG: 2 },
  { id: 'cat-bagel-plain', name: 'Plain Bagel', brand: 'Bakery', category: 'breakfast', servingSize: 1, servingUnit: 'Bagel', calories: 270, proteinG: 10, carbsG: 53, fatG: 1.5, satFatG: 0.3, sodiumMg: 430, fiberG: 2 },
  { id: 'cat-hash-browns', name: 'Hash Brown Patty', brand: 'Generic', category: 'breakfast', servingSize: 1, servingUnit: 'Patty', calories: 140, proteinG: 1, carbsG: 15, fatG: 8, satFatG: 1.5, sodiumMg: 310, fiberG: 1 },

  // Dairy & Alternatives
  { id: 'cat-cream-light', name: 'Cream, Light', brand: 'Dairy', category: 'dairy', servingSize: 45, servingUnit: 'ml', calories: 91, proteinG: 1.2, carbsG: 1.6, fatG: 9, satFatG: 5.5, sodiumMg: 20, fiberG: 0 },
  { id: 'cat-greek-yogurt', name: 'Plain Nonfat Greek Yogurt', brand: 'Fage 0%', category: 'dairy', servingSize: 170, servingUnit: 'g (¾ Cup)', calories: 90, proteinG: 18, carbsG: 5, fatG: 0, satFatG: 0, sodiumMg: 60, fiberG: 0 },
  { id: 'cat-cottage-cheese', name: 'Cottage Cheese, Low Fat (2%)', brand: 'Daisy', category: 'dairy', servingSize: 0.5, servingUnit: 'Cup (113g)', calories: 90, proteinG: 13, carbsG: 5, fatG: 2.5, satFatG: 1.5, sodiumMg: 350, fiberG: 0 },
  { id: 'cat-skim-milk', name: 'Milk, 2% Reduced Fat', brand: 'Dairy', category: 'dairy', servingSize: 1, servingUnit: 'Cup (240ml)', calories: 120, proteinG: 8, carbsG: 12, fatG: 5, satFatG: 3, sodiumMg: 120, fiberG: 0 },
  { id: 'cat-almond-milk', name: 'Unsweetened Almond Milk', brand: 'Silk', category: 'dairy', servingSize: 1, servingUnit: 'Cup (240ml)', calories: 30, proteinG: 1, carbsG: 1, fatG: 2.5, satFatG: 0, sodiumMg: 170, fiberG: 1 },
  { id: 'cat-cheddar', name: 'Cheddar Cheese', brand: 'Tillamook', category: 'dairy', servingSize: 1, servingUnit: 'oz (28g)', calories: 110, proteinG: 7, carbsG: 0, fatG: 9, satFatG: 5.5, sodiumMg: 180, fiberG: 0 },
  { id: 'cat-mozzarella-stick', name: 'Part-Skim String Cheese', brand: 'Sargento', category: 'dairy', servingSize: 1, servingUnit: 'Stick', calories: 80, proteinG: 7, carbsG: 1, fatG: 6, satFatG: 3.5, sodiumMg: 200, fiberG: 0 },
  { id: 'cat-butter', name: 'Butter, Salted', brand: 'Kerrygold', category: 'dairy', servingSize: 1, servingUnit: 'tbsp (14g)', calories: 100, proteinG: 0, carbsG: 0, fatG: 11, satFatG: 7, sodiumMg: 90, fiberG: 0 },

  // Proteins
  { id: 'cat-chicken-breast', name: 'Chicken Breast, Grilled', brand: 'Generic', category: 'protein', servingSize: 4, servingUnit: 'oz (113g)', calories: 187, proteinG: 35, carbsG: 0, fatG: 4, satFatG: 1.1, sodiumMg: 84, fiberG: 0 },
  { id: 'cat-salmon', name: 'Atlantic Salmon, Baked', brand: 'Generic', category: 'protein', servingSize: 4, servingUnit: 'oz (113g)', calories: 233, proteinG: 25, carbsG: 0, fatG: 14, satFatG: 2.8, sodiumMg: 69, fiberG: 0 },
  { id: 'cat-ground-turkey', name: 'Ground Turkey (93/7), Cooked', brand: 'Generic', category: 'protein', servingSize: 4, servingUnit: 'oz (113g)', calories: 170, proteinG: 22, carbsG: 0, fatG: 9, satFatG: 2.5, sodiumMg: 75, fiberG: 0 },
  { id: 'cat-ground-beef', name: 'Lean Ground Beef (90/10)', brand: 'Generic', category: 'protein', servingSize: 4, servingUnit: 'oz (113g)', calories: 200, proteinG: 23, carbsG: 0, fatG: 11, satFatG: 4.5, sodiumMg: 70, fiberG: 0 },
  { id: 'cat-tuna-can', name: 'Tuna in Water, Drained', brand: 'StarKist', category: 'protein', servingSize: 1, servingUnit: 'Can (113g)', calories: 120, proteinG: 27, carbsG: 0, fatG: 1, satFatG: 0.2, sodiumMg: 320, fiberG: 0 },
  { id: 'cat-tofu', name: 'Extra Firm Tofu', brand: 'Nasoya', category: 'protein', servingSize: 3, servingUnit: 'oz (85g)', calories: 80, proteinG: 9, carbsG: 2, fatG: 4.5, satFatG: 0.5, sodiumMg: 10, fiberG: 1 },
  { id: 'cat-shrimp', name: 'Shrimp, Cooked', brand: 'Generic', category: 'protein', servingSize: 4, servingUnit: 'oz (113g)', calories: 112, proteinG: 24, carbsG: 0, fatG: 1, satFatG: 0.2, sodiumMg: 210, fiberG: 0 },
  { id: 'cat-black-beans', name: 'Black Beans, Cooked', brand: 'Generic', category: 'protein', servingSize: 0.5, servingUnit: 'Cup (86g)', calories: 114, proteinG: 8, carbsG: 20, fatG: 0.5, satFatG: 0.1, sodiumMg: 230, fiberG: 7.5 },
  { id: 'cat-deli-turkey', name: 'Oven Roasted Turkey Breast', brand: "Boar's Head", category: 'protein', servingSize: 2, servingUnit: 'oz (56g)', calories: 60, proteinG: 13, carbsG: 1, fatG: 0.5, satFatG: 0, sodiumMg: 460, fiberG: 0 },
  { id: 'cat-whey-shake', name: 'Whey Protein Isolate Shake', brand: 'Optimum', category: 'protein', servingSize: 1, servingUnit: 'Scoop (31g)', calories: 120, proteinG: 24, carbsG: 3, fatG: 1, satFatG: 0.5, sodiumMg: 130, fiberG: 0 },

  // Grains & Breads
  { id: 'cat-brown-rice', name: 'Brown Rice, Cooked', brand: 'Generic', category: 'grains', servingSize: 1, servingUnit: 'Cup (195g)', calories: 216, proteinG: 5, carbsG: 45, fatG: 1.8, satFatG: 0.4, sodiumMg: 10, fiberG: 3.5 },
  { id: 'cat-white-rice', name: 'Jasmine Rice, Cooked', brand: 'Generic', category: 'grains', servingSize: 1, servingUnit: 'Cup (158g)', calories: 205, proteinG: 4.3, carbsG: 45, fatG: 0.4, satFatG: 0.1, sodiumMg: 2, fiberG: 0.6 },
  { id: 'cat-quinoa', name: 'Quinoa, Cooked', brand: 'Generic', category: 'grains', servingSize: 1, servingUnit: 'Cup (185g)', calories: 222, proteinG: 8, carbsG: 39, fatG: 3.6, satFatG: 0.4, sodiumMg: 13, fiberG: 5.2 },
  { id: 'cat-sourdough', name: 'Sourdough Bread', brand: 'Bakery', category: 'grains', servingSize: 1, servingUnit: 'Slice (45g)', calories: 120, proteinG: 4, carbsG: 24, fatG: 0.5, satFatG: 0, sodiumMg: 230, fiberG: 1 },
  { id: 'cat-whole-wheat-bread', name: '100% Whole Wheat Bread', brand: "Dave's Killer", category: 'grains', servingSize: 1, servingUnit: 'Slice (45g)', calories: 110, proteinG: 5, carbsG: 22, fatG: 1.5, satFatG: 0, sodiumMg: 170, fiberG: 5 },
  { id: 'cat-sweet-potato', name: 'Sweet Potato, Baked', brand: 'Generic', category: 'grains', servingSize: 1, servingUnit: 'Medium (130g)', calories: 112, proteinG: 2, carbsG: 26, fatG: 0.1, satFatG: 0, sodiumMg: 72, fiberG: 3.8 },
  { id: 'cat-pasta', name: 'Pasta, Cooked', brand: 'Barilla', category: 'grains', servingSize: 1, servingUnit: 'Cup (140g)', calories: 200, proteinG: 7, carbsG: 42, fatG: 1, satFatG: 0, sodiumMg: 5, fiberG: 2 },
  { id: 'cat-flour-tortilla', name: 'Whole Wheat Tortilla (8")', brand: 'Mission', category: 'grains', servingSize: 1, servingUnit: 'Tortilla', calories: 130, proteinG: 4, carbsG: 21, fatG: 3.5, satFatG: 1.5, sodiumMg: 290, fiberG: 4 },

  // Produce
  { id: 'cat-banana', name: 'Banana, Medium', brand: 'Fresh', category: 'produce', servingSize: 1, servingUnit: 'Medium (118g)', calories: 105, proteinG: 1.3, carbsG: 27, fatG: 0.4, satFatG: 0.1, sodiumMg: 1, fiberG: 3.1 },
  { id: 'cat-apple', name: 'Apple, Honeycrisp', brand: 'Fresh', category: 'produce', servingSize: 1, servingUnit: 'Medium (182g)', calories: 95, proteinG: 0.5, carbsG: 25, fatG: 0.3, satFatG: 0, sodiumMg: 2, fiberG: 4.4 },
  { id: 'cat-blueberries', name: 'Blueberries, Fresh', brand: 'Fresh', category: 'produce', servingSize: 1, servingUnit: 'Cup (148g)', calories: 84, proteinG: 1.1, carbsG: 21, fatG: 0.5, satFatG: 0, sodiumMg: 1, fiberG: 3.6 },
  { id: 'cat-strawberries', name: 'Strawberries, Fresh', brand: 'Fresh', category: 'produce', servingSize: 1, servingUnit: 'Cup (152g)', calories: 49, proteinG: 1, carbsG: 12, fatG: 0.5, satFatG: 0, sodiumMg: 2, fiberG: 3 },
  { id: 'cat-avocado', name: 'Avocado, Half', brand: 'Fresh', category: 'produce', servingSize: 0.5, servingUnit: 'Avocado (75g)', calories: 120, proteinG: 1.5, carbsG: 6.4, fatG: 11, satFatG: 1.6, sodiumMg: 5, fiberG: 5 },
  { id: 'cat-broccoli', name: 'Broccoli, Steamed', brand: 'Fresh', category: 'produce', servingSize: 1, servingUnit: 'Cup (91g)', calories: 35, proteinG: 2.5, carbsG: 7, fatG: 0.4, satFatG: 0, sodiumMg: 33, fiberG: 2.6 },
  { id: 'cat-spinach', name: 'Baby Spinach, Raw', brand: 'Fresh', category: 'produce', servingSize: 2, servingUnit: 'Cups (60g)', calories: 14, proteinG: 1.7, carbsG: 2.2, fatG: 0.2, satFatG: 0, sodiumMg: 47, fiberG: 1.3 },
  { id: 'cat-mixed-greens', name: 'Spring Mix Salad Greens', brand: 'Fresh', category: 'produce', servingSize: 2, servingUnit: 'Cups (60g)', calories: 15, proteinG: 1.5, carbsG: 3, fatG: 0, satFatG: 0, sodiumMg: 35, fiberG: 1.5 },
  { id: 'cat-carrots', name: 'Baby Carrots', brand: 'Fresh', category: 'produce', servingSize: 10, servingUnit: 'Pieces (100g)', calories: 35, proteinG: 0.6, carbsG: 8.2, fatG: 0.1, satFatG: 0, sodiumMg: 78, fiberG: 2.9 },
  { id: 'cat-raspberries', name: 'Raspberries, Fresh', brand: 'Fresh', category: 'produce', servingSize: 1, servingUnit: 'Cup (123g)', calories: 64, proteinG: 1.5, carbsG: 14.7, fatG: 0.8, satFatG: 0, sodiumMg: 1, fiberG: 8 },

  // Snacks
  { id: 'cat-clif-bar', name: 'Clif Bar, Cool Mint Chocolate', brand: 'Clif Bar', category: 'snacks', servingSize: 1, servingUnit: 'Bar (68g)', calories: 250, proteinG: 9, carbsG: 44, fatG: 5, satFatG: 1.5, sodiumMg: 170, fiberG: 4 },
  { id: 'cat-gummies', name: 'Calcium + D3 Gummies', brand: 'Vitafusion', category: 'snacks', servingSize: 2, servingUnit: 'Pieces', calories: 30, proteinG: 0, carbsG: 7, fatG: 0, satFatG: 0, sodiumMg: 10, fiberG: 0 },
  { id: 'cat-almonds', name: 'Almonds, Roasted Unsalted', brand: 'Blue Diamond', category: 'snacks', servingSize: 1, servingUnit: 'oz (28g)', calories: 164, proteinG: 6, carbsG: 6, fatG: 14, satFatG: 1.1, sodiumMg: 0, fiberG: 3.5 },
  { id: 'cat-peanut-butter', name: 'Peanut Butter, Natural', brand: 'Teddie', category: 'snacks', servingSize: 2, servingUnit: 'tbsp (32g)', calories: 190, proteinG: 8, carbsG: 6, fatG: 16, satFatG: 2.5, sodiumMg: 75, fiberG: 3 },
  { id: 'cat-hummus', name: 'Classic Hummus', brand: 'Sabra', category: 'snacks', servingSize: 2, servingUnit: 'tbsp (28g)', calories: 70, proteinG: 2, carbsG: 4, fatG: 5, satFatG: 0.5, sodiumMg: 130, fiberG: 1 },
  { id: 'cat-popcorn', name: 'Air-Popped Popcorn', brand: 'SkinnyPop', category: 'snacks', servingSize: 3.75, servingUnit: 'Cups (28g)', calories: 150, proteinG: 2, carbsG: 15, fatG: 10, satFatG: 1, sodiumMg: 75, fiberG: 3 },
  { id: 'cat-dark-choc', name: 'Dark Chocolate (70% Cacao)', brand: 'Lindt', category: 'snacks', servingSize: 2, servingUnit: 'Squares (20g)', calories: 115, proteinG: 1.5, carbsG: 10, fatG: 8, satFatG: 5, sodiumMg: 5, fiberG: 2 },
  { id: 'cat-walnuts', name: 'Walnuts, Halves', brand: 'Generic', category: 'snacks', servingSize: 1, servingUnit: 'oz (28g)', calories: 185, proteinG: 4.3, carbsG: 3.9, fatG: 18.5, satFatG: 1.7, sodiumMg: 1, fiberG: 1.9 },
  { id: 'cat-rice-cake', name: 'Brown Rice Cake, Lightly Salted', brand: 'Quaker', category: 'snacks', servingSize: 1, servingUnit: 'Cake', calories: 35, proteinG: 1, carbsG: 7, fatG: 0, satFatG: 0, sodiumMg: 15, fiberG: 0 },

  // Beverages
  { id: 'cat-black-coffee', name: 'Brewed Coffee, Black', brand: 'Generic', category: 'beverages', servingSize: 12, servingUnit: 'fl oz', calories: 5, proteinG: 0.3, carbsG: 0, fatG: 0, satFatG: 0, sodiumMg: 5, fiberG: 0 },
  { id: 'cat-latte', name: 'Caffe Latte (2% Milk)', brand: 'Starbucks', category: 'beverages', servingSize: 12, servingUnit: 'fl oz (Tall)', calories: 150, proteinG: 10, carbsG: 14, fatG: 6, satFatG: 3.5, sodiumMg: 135, fiberG: 0 },
  { id: 'cat-green-tea', name: 'Green Tea, Unsweetened', brand: 'Generic', category: 'beverages', servingSize: 8, servingUnit: 'fl oz', calories: 0, proteinG: 0, carbsG: 0, fatG: 0, satFatG: 0, sodiumMg: 0, fiberG: 0 },
  { id: 'cat-orange-juice', name: 'Orange Juice', brand: 'Tropicana', category: 'beverages', servingSize: 8, servingUnit: 'fl oz', calories: 110, proteinG: 2, carbsG: 26, fatG: 0, satFatG: 0, sodiumMg: 0, fiberG: 0 },
  { id: 'cat-olive-oil', name: 'Extra Virgin Olive Oil', brand: 'California Olive', category: 'other', servingSize: 1, servingUnit: 'tbsp (14g)', calories: 120, proteinG: 0, carbsG: 0, fatG: 14, satFatG: 2, sodiumMg: 0, fiberG: 0 },

  // Meals
  { id: 'cat-grilled-chk-salad', name: 'Grilled Chicken Caesar Salad', brand: 'Deli', category: 'meals', servingSize: 1, servingUnit: 'Bowl', calories: 420, proteinG: 34, carbsG: 16, fatG: 24, satFatG: 5.5, sodiumMg: 780, fiberG: 4 },
  { id: 'cat-burrito-bowl', name: 'Chicken Burrito Bowl', brand: 'Fast Casual', category: 'meals', servingSize: 1, servingUnit: 'Bowl', calories: 640, proteinG: 46, carbsG: 62, fatG: 22, satFatG: 6.5, sodiumMg: 1120, fiberG: 12 },
  { id: 'cat-turkey-sandwich', name: 'Turkey & Swiss on Whole Wheat', brand: 'Homemade', category: 'meals', servingSize: 1, servingUnit: 'Sandwich', calories: 380, proteinG: 28, carbsG: 44, fatG: 11, satFatG: 4.5, sodiumMg: 760, fiberG: 6 },
  { id: 'cat-pizza-slice', name: 'Margherita Pizza Slice', brand: 'Pizzeria', category: 'meals', servingSize: 1, servingUnit: 'Slice', calories: 270, proteinG: 12, carbsG: 32, fatG: 10, satFatG: 4.5, sodiumMg: 540, fiberG: 2 },
  { id: 'cat-salmon-bowl', name: 'Salmon, Rice & Broccoli Bowl', brand: 'Homemade', category: 'meals', servingSize: 1, servingUnit: 'Bowl', calories: 495, proteinG: 32, carbsG: 53, fatG: 17, satFatG: 3.3, sodiumMg: 340, fiberG: 6 },
  { id: 'cat-chili', name: 'Turkey & Black Bean Chili', brand: 'Homemade', category: 'meals', servingSize: 1.5, servingUnit: 'Cups', calories: 340, proteinG: 28, carbsG: 34, fatG: 9, satFatG: 2.2, sodiumMg: 620, fiberG: 10 },
];
